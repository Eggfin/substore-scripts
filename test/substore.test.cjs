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
const us = 'Host-V-美国';
const home = 'Host-V-家宽';
const la = 'Panstar-V-洛杉矶';

test('缺失、重名及空输入不会产生无效默认项，ST 仅接受白名单', () => {
  assert.throws(() => generate([]), /没有可用节点/);
  for (let mask = 0; mask < 8; ++mask) {
    const allowed = [us, home, la].filter((_, i) => mask & (1 << i));
    const config = generate(['other', 'DIRECT', 'GLOBAL', 'ST', ...allowed.slice().reverse(), ...allowed], true);
    const groups = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
    assert.equal(Object.keys(groups).length, 11);
    assert.deepEqual(groups.GLOBAL.proxies, config.proxies.map(p => p.name));
    assert.deepEqual(groups.ST.proxies, allowed.length ? allowed : ['REJECT']);
    assert.equal(groups.ST['empty-fallback'], 'REJECT');
    assert.equal(groups.ST['default-selected'], allowed[0] || 'REJECT');
    for (const name of ['🤖 AI服务', '🟢 OpenAI']) {
      assert.deepEqual(groups[name].proxies, [...allowed, main]);
      assert.equal(groups[name]['default-selected'], allowed[0] || main);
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
  for (const host of ['pixel.facebook.com', 'analytics.facebook.com', 'advertising.apple.com',
    'api-adservices.apple.com', 'iad.apple.com', 'iadsdk.apple.com', 'browser-intake-datadoghq.com']) {
    order('DOMAIN-SUFFIX,claude.ai,ST', 'DOMAIN,' + host + ',🛑 广告拦截',
      'RULE-SET,OpenAI,🟢 OpenAI,no-resolve', 'DOMAIN-SUFFIX,facebook.com,🤖 AI服务',
      'DOMAIN-SUFFIX,apple.com,🍎 苹果服务');
  }
  order('DOMAIN,static.cloudflareinsights.com,' + main, 'RULE-SET,OpenAI,🟢 OpenAI,no-resolve',
    'RULE-SET,Gemini,🤖 AI服务', 'RULE-SET,Copilot,🤖 AI服务,no-resolve',
    'DOMAIN-SUFFIX,bitget.com,💱 交易所', 'RULE-SET,Crypto,💱 交易所',
    'DOMAIN-SUFFIX,icloud.com,🍎 苹果服务', 'RULE-SET,Ads,🛑 广告拦截',
    'DOMAIN-SUFFIX,cn,DIRECT', 'RULE-SET,CN,DIRECT', 'RULE-SET,CNIP,DIRECT,no-resolve',
    'RULE-SET,Apple,🍎 苹果服务,no-resolve', 'RULE-SET,Foreign,' + main,
    'RULE-SET,CNIP,DIRECT', 'MATCH,🐟 漏网之鱼');
  const providers = config['rule-providers'];
  assert.match(providers.Apple.url, /\/Apple\/Apple_Classical\.yaml$/);
  assert.notEqual(providers.Apple.path, './ruleset/v2-apple.yaml');
  assert.equal(dns['nameserver-policy']['rule-set:AppleCN'], 'https://223.5.5.5/dns-query');
  const refs = rules.filter(s => s.startsWith('RULE-SET,')).map(s => s.split(',')[1]);
  for (const key of Object.keys(dns['nameserver-policy'])) {
    if (key.startsWith('rule-set:')) refs.push(key.slice('rule-set:'.length));
  }
  assert.deepEqual(new Set(refs), new Set(Object.keys(providers)));
});

test('AI 与媒体组仍可分别选择，保留核心手写规则和 ST 入口', () => {
  const config = generate(['Host-H', 'other', 'Digital-V-洛杉矶']);
  const byName = Object.fromEntries(config['proxy-groups'].map(g => [g.name, g]));
  for (const name of ['🤖 AI服务', '🟢 OpenAI']) {
    assert.equal(byName[name]['default-selected'], 'Host-H');
    assert.deepEqual(byName[name].proxies, ['Host-H', 'Digital-V-洛杉矶', main]);
  }
  for (const name of ['✈️ Telegram', '📺 YouTube']) {
    assert.deepEqual(byName[name].proxies, [main, 'other', 'Digital-V-洛杉矶']);
  }
  assert.equal(config.rules.filter(s => s.endsWith(',ST')).length, 15);
  for (const fixed of [
    'DOMAIN-SUFFIX,anthropic.com,ST', 'DOMAIN-SUFFIX,openai.com,🟢 OpenAI',
    'DOMAIN-SUFFIX,chatgpt.com,🟢 OpenAI', 'DOMAIN-SUFFIX,mtgglobals.com,🛑 广告拦截',
    'DOMAIN,ads-cloud.rovio.com,🛑 广告拦截', 'DOMAIN,aistudio.google.com,🤖 AI服务',
    'DOMAIN-SUFFIX,krbitget.com,💱 交易所', 'DOMAIN,appapi.gdrichem.com,💱 交易所'
  ]) assert.ok(config.rules.includes(fixed), fixed);
});
