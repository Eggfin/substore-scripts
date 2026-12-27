const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const script = new vm.Script(fs.readFileSync(path.join(__dirname, '../substore.js'), 'utf8'));

// 只模拟 Sub-Store 的配置读写。不会访问网络或读取真实订阅。
function generate(names, fallback = false) {
  const input = JSON.stringify({proxies: names.map(name => ({name}))});
  const ctx = {
    ProxyUtils: {yaml: {safeLoad: JSON.parse, dump: JSON.stringify}},
    $content: fallback ? undefined : input,
    $files: [input]
  };
  script.runInNewContext(ctx, {timeout: 1000});
  return JSON.parse(ctx.$content);
}

const main = '🚀 节点选择';
const dedione = 'Dedione-V-La';
const digV = 'Digital-V-洛杉矶';
const digH = 'Digital-H-洛杉矶';
const la = 'Panstar-V-洛杉矶';
const panstarSocks = 'Panstar-US-Socks5';
const us = 'Host-V-美国';
const home = 'Host-V-家宽';
const claudeAllowed = [dedione, digV, digH, la, panstarSocks, us, home];

test('缺失、重名及空输入不会产生无效默认项，Claude 仅接受白名单', () => {
  assert.throws(() => generate([]), /没有可用节点/);
  for (let mask = 0; mask < (1 << claudeAllowed.length); ++mask) {
    const allowed = claudeAllowed.filter((_, i) => mask & (1 << i));
    const config = generate(['other', 'DIRECT', 'GLOBAL', 'Claude', '⚡ 推送自动优选', ...allowed.slice().reverse(), ...allowed], true);
    const groups = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
    const candidates = [us, la, dedione, digV, digH, panstarSocks].filter(n => allowed.includes(n));
    assert.equal(Object.keys(groups).length, candidates.length ? 16 : 15);
    const push = groups['🔔 Apple Push'];
    const speed = groups['⚡ 推送自动优选'];
    const fallback = groups['🔔 推送故障转移'];
    const names = config.proxies.map(p => p.name);
    assert.equal(speed.type, 'url-test');
    assert.equal(speed.interval, 300);
    assert.equal(speed.tolerance, 80);
    assert.deepEqual(speed.proxies, names);
    assert.equal(push.type, 'select');
    assert.equal(push['default-selected'], speed.name);
    assert.deepEqual(push.proxies, [
      speed.name, ...(candidates.length ? [fallback.name] : []), 'DIRECT', ...names
    ]);
    if (candidates.length) {
      assert.equal(fallback.type, 'fallback');
      assert.deepEqual(fallback.proxies, candidates);
    } else {
      assert.equal(fallback, undefined);
    }
    assert.equal(groups.ST, undefined);
    assert.deepEqual(groups.GLOBAL.proxies, config.proxies.map(p => p.name));
    assert.deepEqual(groups.Claude.proxies, allowed.length ? allowed : ['REJECT']);
    assert.equal(groups.Claude['empty-fallback'], 'REJECT');
    assert.equal(groups.Claude['default-selected'], allowed[0] || 'REJECT');
    for (const name of ['🤖 AI服务', '🟢 OpenAI']) {
      assert.deepEqual(groups[name].proxies, ['🇺🇸 美国故障转移', ...allowed, main]);
      assert.equal(groups[name]['default-selected'], '🇺🇸 美国故障转移');
    }
    for (const g of Object.values(groups)) {
      assert.equal(new Set(g.proxies).size, g.proxies.length);
      if ('default-selected' in g) assert.ok(g.proxies.includes(g['default-selected']));
    }
  }
});

test('精准例外优先于服务组，保留 Apple 核心与国内分流顺序', () => {
  const config = generate(['other', 'Host-H']);
  const {rules, dns} = config;
  assert.equal(new Set(rules).size, rules.length);
  function order(...expected) {
    let last = -1;
    for (const rule of expected) {
      const index = rules.indexOf(rule);
      assert.ok(index > last, '规则缺失或顺序异常：' + rule);
      last = index;
    }
  }
  for (const host of ['pixel.facebook.com', 'analytics.facebook.com', 'browser-intake-datadoghq.com']) {
    order('DOMAIN-SUFFIX,claude.ai,Claude', 'DOMAIN,' + host + ',🛑 广告拦截',
      'RULE-SET,OpenAI,🟢 OpenAI,no-resolve', 'DOMAIN-SUFFIX,facebook.com,🤖 AI服务',
      'DOMAIN-SUFFIX,apple.com,🍎 苹果服务');
  }
  for (const host of ['advertising.apple.com', 'api-adservices.apple.com', 'iad.apple.com', 'iadsdk.apple.com']) {
    order('DOMAIN-SUFFIX,claude.ai,Claude', 'DOMAIN-SUFFIX,' + host + ',🛑 广告拦截',
      'RULE-SET,OpenAI,🟢 OpenAI,no-resolve', 'DOMAIN-SUFFIX,apple.com,🍎 苹果服务');
  }
  order('DOMAIN,static.cloudflareinsights.com,' + main, 'RULE-SET,OpenAI,🟢 OpenAI,no-resolve',
    'RULE-SET,Gemini,🤖 AI服务', 'RULE-SET,Copilot,🤖 AI服务,no-resolve',
    'DOMAIN-SUFFIX,bitget.com,💱 交易所', 'RULE-SET,Crypto,💱 交易所',
    'DOMAIN-SUFFIX,icloud.com,DIRECT', 'DOMAIN-SUFFIX,icloud-content.com,DIRECT',
    'DOMAIN-SUFFIX,apple-cloudkit.com,DIRECT', 'DOMAIN-SUFFIX,apple-livephotoskit.com,DIRECT',
    'DOMAIN-SUFFIX,mzstatic.com,DIRECT',
    'DOMAIN,captive.apple.com,DIRECT', 'DOMAIN,swcdn.apple.com,DIRECT',
    'DOMAIN,mesu.apple.com,DIRECT', 'DOMAIN,appldnld.apple.com,DIRECT',
    'DOMAIN,updates.cdn-apple.com,DIRECT', 'DOMAIN,updates-http.cdn-apple.com,DIRECT',
    'DOMAIN,iosapps.itunes.apple.com,DIRECT', 'DOMAIN,osxapps.itunes.apple.com,DIRECT',
    'DOMAIN-SUFFIX,tv.apple.com,🎬 Apple TV+', 'DOMAIN-SUFFIX,tv.applemusic.com,🎬 Apple TV+',
    'DOMAIN,uts-api.itunes.apple.com,🎬 Apple TV+', 'DOMAIN,play.itunes.apple.com,🎬 Apple TV+',
    'DOMAIN,play-edge.itunes.apple.com,🎬 Apple TV+', 'DOMAIN,hls.itunes.apple.com,🎬 Apple TV+',
    'DOMAIN,hls-amt.itunes.apple.com,🎬 Apple TV+', 'DOMAIN,np-edge.itunes.apple.com,🎬 Apple TV+',
    'DOMAIN,apple-tv-plus-press.apple.com,🎬 Apple TV+',
    'DOMAIN-SUFFIX,apple.com,🍎 苹果服务', 'RULE-SET,Ads,🛑 广告拦截',
    'DOMAIN-SUFFIX,cn,DIRECT', 'RULE-SET,CN,DIRECT', 'RULE-SET,CNIP,DIRECT,no-resolve',
    'RULE-SET,Apple,🍎 苹果服务,no-resolve', 'RULE-SET,Foreign,' + main,
    'RULE-SET,CNIP,DIRECT', 'MATCH,🐟 漏网之鱼');
  const providers = config['rule-providers'];
  assert.match(providers.Apple.url, /\/Apple\/Apple_Classical\.yaml$/);
  assert.notEqual(providers.Apple.path, './ruleset/v2-apple.yaml');
  for (const key of ['+.icloud.com', '+.icloud-content.com', '+.apple-cloudkit.com',
    '+.apple-livephotoskit.com', 'iosapps.itunes.apple.com', 'osxapps.itunes.apple.com',
    'rule-set:AppleCN']) {
    assert.equal(dns['nameserver-policy'][key], 'https://223.5.5.5/dns-query');
  }
  const appleTvGroup = config['proxy-groups'].find(g => g.name === '🎬 Apple TV+');
  assert.equal(appleTvGroup['default-selected'], main);
  assert.equal(appleTvGroup.proxies[0], main);
  assert.ok(!appleTvGroup.proxies.includes('DIRECT'));
  const appleGroup = config['proxy-groups'].find(g => g.name === '🍎 苹果服务');
  assert.equal(appleGroup['default-selected'], main);
  assert.equal(appleGroup.proxies[0], main);
  assert.equal(appleGroup.proxies[1], 'DIRECT');
  const refs = rules.filter(s => s.startsWith('RULE-SET,')).map(s => s.split(',')[1]);
  for (const key of Object.keys(dns['nameserver-policy'])) {
    if (key.startsWith('rule-set:')) refs.push(key.slice('rule-set:'.length));
  }
  assert.deepEqual(new Set(refs), new Set(Object.keys(providers)));
});

test('AI 与媒体组仍可分别选择，保留核心手写规则和 Claude 入口', () => {
  const config = generate(['Host-H', 'other', 'Digital-V-洛杉矶']);
  const byName = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
  for (const name of ['🤖 AI服务', '🟢 OpenAI']) {
    assert.equal(byName[name]['default-selected'], '🇺🇸 美国故障转移');
    assert.deepEqual(byName[name].proxies, ['🇺🇸 美国故障转移', 'Digital-V-洛杉矶', 'Host-H', main]);
  }
  for (const name of ['✈️ Telegram', '📺 YouTube']) {
    assert.deepEqual(byName[name].proxies, [main, 'other', 'Digital-V-洛杉矶']);
  }
  assert.equal(config.rules.filter(s => s.endsWith(',Claude')).length, 15);
  for (const fixed of [
    'DOMAIN-SUFFIX,anthropic.com,Claude', 'DOMAIN-SUFFIX,openai.com,🟢 OpenAI',
    'DOMAIN-SUFFIX,chatgpt.com,🟢 OpenAI', 'DOMAIN-SUFFIX,mtgglobals.com,🛑 广告拦截',
    'DOMAIN,ads-cloud.rovio.com,🛑 广告拦截', 'DOMAIN,aistudio.google.com,🤖 AI服务',
    'DOMAIN-SUFFIX,krbitget.com,💱 交易所', 'DOMAIN,appapi.gdrichem.com,💱 交易所'
  ]) assert.ok(config.rules.includes(fixed), fixed);
});

test('美国故障转移只接收明确许可节点、按固定顺序排列，不含直连和其他地区', () => {
  const config = generate(['Dedione-V-La', 'Host-H', 'Host-V-家宽', 'Panstar-V-洛杉矶', 'Panstar-US-Socks5',
    'NBcloud-V-日本', 'Digital-H-洛杉矶', 'Digital-V-洛杉矶', 'Host-V-美国', 'Dedione-V-La']);
  const groups = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
  const group = groups['🇺🇸 美国故障转移'];
  assert.equal(group.type, 'fallback');
  assert.deepEqual(group.proxies, ['Dedione-V-La', 'Digital-V-洛杉矶', 'Digital-H-洛杉矶', 'Panstar-V-洛杉矶', 'Panstar-US-Socks5', 'Host-V-美国']);
  assert.equal(group.url, 'http://www.gstatic.com/generate_204');
  assert.equal(group['empty-fallback'], 'REJECT');
  assert.equal(group.interval, 300);
  assert.equal(group.lazy, true);
  for (const name of [main, '🤖 AI服务', '🟢 OpenAI']) {
    assert.equal(groups[name].proxies[0], group.name);
    assert.equal(groups[name]['default-selected'], group.name);
    assert.equal(groups[name].type, 'select');
    assert.ok(groups[name].proxies.includes('Dedione-V-La'));
  }
  assert.deepEqual(groups.Claude.proxies, [dedione, digV, digH, la, panstarSocks, us, home]);
  assert.ok(!groups.GLOBAL.proxies.includes(group.name));
});

test('美国白名单全部缺失时显式拒绝，并保留原来的手动节点入口', () => {
  const config = generate(['NBcloud-V-日本', 'Host-H', 'Host-V-家宽']);
  const groups = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
  assert.equal(groups['🇺🇸 美国故障转移'].type, 'select');
  assert.deepEqual(groups['🇺🇸 美国故障转移'].proxies, ['REJECT']);
  assert.deepEqual(groups[main].proxies, ['🇺🇸 美国故障转移', 'NBcloud-V-日本', 'Host-H', 'Host-V-家宽', 'DIRECT']);
});

test('Mac 扩展只将美国自动组改为 select，其他配置保持原样', () => {
  const config = generate(['Dedione-V-La', 'Host-H', 'Host-V-美国']);
  const scriptPath = path.join(__dirname, '../mac/sticky-override.js');
  // 缺失脚本时，等价于未应用扩展，测试应失败。
  const source = fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : 'function main(config) { return config; }';
  const ctx = vm.createContext({});
  vm.runInContext(source, ctx);
  const result = JSON.parse(JSON.stringify(ctx.main(JSON.parse(JSON.stringify(config)))));
  const group = result['proxy-groups'].find(g => g.name === '🇺🇸 美国故障转移');
  assert.equal(group.type, 'select');
  assert.deepEqual(group.proxies, ['Dedione-V-La', 'Host-V-美国']);
  assert.equal(group['default-selected'], 'Dedione-V-La');
  assert.equal(group.interval, undefined);
  const other = c => c['proxy-groups'].filter(g => g.name !== group.name);
  assert.deepEqual(other(result), other(config));
  assert.deepEqual(result.rules, config.rules);
  assert.deepEqual(result.dns, config.dns);
  const empty = JSON.parse(JSON.stringify(ctx.main(generate(['Host-H']))));
  assert.deepEqual(empty['proxy-groups'].find(g => g.name === group.name).proxies, ['REJECT']);
});

test('APNs 的 13 条规则优先于其他服务集、Apple 和 CN，保留局域网直连', () => {
  const {rules} = generate([la, dedione]);
  const push = rules.filter(r => r.split(',')[2] === '🔔 Apple Push');
  assert.deepEqual(push, [
    'DOMAIN-SUFFIX,push.apple.com,🔔 Apple Push',
    'IP-CIDR,17.249.0.0/16,🔔 Apple Push,no-resolve',
    'IP-CIDR,17.252.0.0/16,🔔 Apple Push,no-resolve',
    'IP-CIDR,17.57.144.0/22,🔔 Apple Push,no-resolve',
    'IP-CIDR,17.188.128.0/18,🔔 Apple Push,no-resolve',
    'IP-CIDR,17.188.20.0/23,🔔 Apple Push,no-resolve',
    'IP-CIDR6,2620:149:a44::/48,🔔 Apple Push,no-resolve',
    'IP-CIDR6,2403:300:a42::/48,🔔 Apple Push,no-resolve',
    'IP-CIDR6,2403:300:a51::/48,🔔 Apple Push,no-resolve',
    'IP-CIDR6,2a01:b740:a42::/48,🔔 Apple Push,no-resolve',
    'DOMAIN-SUFFIX,push.apple.com.cn,🔔 Apple Push',
    'DOMAIN-SUFFIX,akadns.net,🔔 Apple Push',
    'DOMAIN-KEYWORD,apple.com.edgekey.net,🔔 Apple Push',
  ]);
  assert.ok(rules.indexOf(push[0]) > rules.indexOf('IP-CIDR6,fe80::/10,DIRECT,no-resolve'));
  assert.ok(rules.indexOf(push.at(-1)) < rules.findIndex(r => r.startsWith('RULE-SET,')));
  for (const rule of ['DOMAIN-SUFFIX,apple.com,🍎 苹果服务', 'DOMAIN-SUFFIX,cn,DIRECT']) {
    assert.ok(rules.indexOf(push.at(-1)) < rules.indexOf(rule));
  }
});
