// AndroidTablet SFA 的 Sub-Store 文件脚本：把组合订阅节点并入 AndroidTablet sing-box 模板。
// 输入使用 Release 下载的 AndroidTablet 严格 JSON config-android-tablet.json；不要直接输入 JSONC 注释文件。
// 输出是完整 AndroidTablet sing-box 配置，不是单独的节点列表。
// 本脚本不读取本地文件系统；模板由 Sub-Store 文件脚本上下文通过 $content 或 $files 提供。
// Sub-Store 文件脚本接口说明：https://sub-store-org.github.io/doc/file/scripts

const diagnosticPlatform = 'AndroidTablet'
const MAX_DIAGNOSTIC_DETAILS = 20
function safeTag(value) {
  if (typeof value !== 'string') return '<非字符串标签>'
  const clipped = value.length > 64 ? `${value.slice(0, 64)}…` : value
  return JSON.stringify(clipped)
}
function actualType(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}
function fieldIssue(node, field, expectedType, constraint, validator, missingCode, typeCode, valueCode) {
  const exists = Object.prototype.hasOwnProperty.call(node, field)
  const value = node[field]
  if (!exists || value === undefined) return { code: missingCode, reason: '字段缺失', expected: expectedType, constraint, actual: 'missing' }
  if (actualType(value) !== expectedType) return { code: typeCode, reason: '类型错误', expected: expectedType, constraint, actual: actualType(value) }
  if (!validator(value)) return { code: valueCode, reason: '字段取值非法', expected: expectedType, constraint, actual: actualType(value) }
  return null
}
function formatDiagnostics(errors, stats) {
  const counts = {}
  for (const error of errors) counts[error.code] = (counts[error.code] || 0) + 1
  const details = errors.slice(0, MAX_DIAGNOSTIC_DETAILS).map(error =>
    `[${error.code}] 平台=${diagnosticPlatform} 阶段=${error.stage} ${error.location || `节点索引=${error.index}`} tag=${safeTag(error.tag)} ${error.message}`)
  const omitted = errors.length - details.length
  const skipped = Object.entries(stats.skipped).map(([reason, count]) => `${reason}:${count}`).join(',') || '无'
  const regions = Object.entries(stats.regions).map(([region, count]) => `${region}:${count}`).join(',')
  const distribution = Object.entries(counts).map(([code, count]) => `${code}:${count}`).join(',')
  return `SubStore 生成失败：平台=${diagnosticPlatform} 组合订阅=${collectionName} 总节点=${stats.total} B=${stats.b} 自建=${stats.custom} 地区节点={${regions}} 正常跳过={${skipped}} 异常=${errors.length} 错误分布={${distribution}}${omitted ? `（另有 ${omitted} 条详情省略）` : ''}\n${details.join('\n')}`
}

// 优先使用当前文件脚本收到的主内容；若没有主内容，则取文件列表的第一个文件。
// $content / $files 是 Sub-Store 文件脚本环境提供的全局变量。
const source = $content ?? $files?.[0]
if (typeof source !== 'string' || !source.trim()) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=TEMPLATE_LOAD：缺少公开配置模板；请将 Release 中的 config-android-tablet.json 作为脚本输入`)
}

// Release 附件是工作流从 JSONC 生成的严格 JSON。
let config
try {
  config = JSON.parse(source)
} catch (error) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=TEMPLATE_LOAD：严格 JSON 解析失败（异常类型=${error?.name || 'Error'}）；未输出原始异常内容`)
}
if (!config || !Array.isArray(config.outbounds)) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=TEMPLATE_LOAD：模板缺少 outbounds 数组（实际类型=${actualType(config?.outbounds)}）`)
}

// 这里填写 Sub-Store 中已经存在的组合订阅名称，而不是订阅链接、文件名或节点名。
// produceArtifact 会按此名称读取组合订阅，并转换成 sing-box 格式的出站数组。
const collectionName = 'singbox合成'
if (!collectionName.trim()) {
  throw new Error('请先填写 Sub-Store 组合订阅名称')
}

// 从 Sub-Store 获取组合订阅的 sing-box 节点。
// type: collection 表示读取组合订阅；platform 指定输出平台；
// produceType: internal 表示在 Sub-Store 内部直接取得转换结果，不生成外部下载文件。
let produced
try {
  produced = await produceArtifact({
    type: 'collection',
    name: collectionName,
    platform: 'sing-box',
    produceType: 'internal'
  })
} catch (error) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=COLLECTION_FETCH 组合订阅=${collectionName} 获取失败（异常类型=${error?.name || 'Error'}）；原始异常已省略以保护隐私`)
}
if (!Array.isArray(produced) || produced.length === 0) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=COLLECTION_FETCH 组合订阅=${collectionName} 返回数据无效（预期=非空数组，实际类型=${actualType(produced)}，节点数=${Array.isArray(produced) ? produced.length : '不可用'}）`)
}

// 地区识别规则。节点标签去掉开头的 B- 后，用这里的关键词判断地区。
// 每个地区配置两类正则：
// 1. 中文地名、旗帜或英文全称（忽略大小写）；
// 2. 独立的大写地区代码（大小写敏感），代码前不能紧邻大写字母，后面须为
//    字符串结尾、非字母字符或数字。这样可匹配 B-US-1TCP 中的 US，
//    同时避免把 UKR 中的 KR 误识别成韩国。
const regions = [
  { name: '美国', patterns: [/美|🇺🇸|united[ -]?states/i, /(?:^|[^A-Z])USA?(?=$|[^A-Za-z])/] },
  { name: '新加坡', patterns: [/新加坡|🇸🇬|singapore/i, /(?:^|[^A-Z])SG(?=$|[^A-Za-z])/] },
  { name: '台湾', patterns: [/台|🇹🇼|taiwan/i, /(?:^|[^A-Z])TW(?=$|[^A-Za-z])/] },
  { name: '日本', patterns: [/日|🇯🇵|japan/i, /(?:^|[^A-Z])JP(?=$|[^A-Za-z])/] },
  { name: '韩国', patterns: [/韩|🇰🇷|korea/i, /(?:^|[^A-Z])KR(?=$|[^A-Za-z])/] },
  { name: '香港', patterns: [/港|🇭🇰|hong[ -]?kong/i, /(?:^|[^A-Z])HK(?=$|[^A-Za-z])/] }
]

// 只接收 B 与三个固定自建标签。旧组合中已作废的 A 在两轮校验前均跳过。
const isProviderNode = tag => tag.startsWith('B-')
const customTags = ['自建-VPS-WS', '自建-VPS-CFtunnel', '自建-VPS-直连']

// 每个入选节点只属于一个国家组或一个手动备用组，不改变原始 TLS 参数。
const groups = new Map()
const backupTag = '⚠️ B 备用（跳过证书验证）'

// existingTags 用于防止订阅节点标签与模板已有标签冲突，也防止订阅内部重复标签。
let existingTags
try {
  existingTags = new Set(config.outbounds.map(outbound => outbound.tag))
} catch (error) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=TEMPLATE_LOAD：读取模板出站标签失败（异常类型=${error?.name || 'Error'}）；原始异常已省略`)
}
// selected 保存最终允许并入模板的代理出站。
const selected = []
// dynamicGroups 与订阅节点分开保存，最终先写策略组再写其成员节点。
const dynamicGroups = []
// customMembers 记录组合订阅里找到的自建节点标签。
const customMembers = []

// 只读预检：沿用下方原有筛选边界，只把原本会失败的字段/重复标签错误汇总。
// 发现错误后立即终止，不进入任何组生成或配置写入步骤。
const validationErrors = []
const firstTemplateTagIndex = new Map()
config.outbounds.forEach((outbound, index) => {
  const templateTag = outbound && typeof outbound === 'object' ? outbound.tag : undefined
  if (typeof templateTag === 'string' && !firstTemplateTagIndex.has(templateTag)) firstTemplateTagIndex.set(templateTag, index)
})
const firstSubscriptionTagIndex = new Map()
const diagnosticStats = {
  total: produced.length,
  b: 0,
  custom: 0,
  regions: Object.fromEntries(regions.map(region => [region.name, 0])),
  skipped: {}
}
const incrementSkip = reason => { diagnosticStats.skipped[reason] = (diagnosticStats.skipped[reason] || 0) + 1 }
const addDiagnostic = (code, stage, index, tag, message, location) => {
  validationErrors.push({ code, stage, index, tag, message, location })
}
for (let index = 0; index < produced.length; index++) {
  const proxy = produced[index]
  const tag = proxy && proxy.tag
  if (typeof tag !== 'string') {
    incrementSkip('标签缺失或非字符串（沿用原规则跳过）')
    continue
  }
  const isCustom = customTags.includes(tag)
  if (!isCustom && !isProviderNode(tag)) {
    incrementSkip('非 B 且非自建节点')
    continue
  }
  if (isCustom) diagnosticStats.custom++
  else diagnosticStats.b++
  const country = isCustom ? '' : tag.slice(2)
  const matchingRegions = isCustom ? [] : regions.filter(region => region.patterns.some(pattern => pattern.test(country)))
  if (!isCustom && matchingRegions.length === 0) {
    incrementSkip('未识别地区（沿用原规则跳过）')
    continue
  }
  if (matchingRegions.length === 1) diagnosticStats.regions[matchingRegions[0].name]++
  if (matchingRegions.length > 1) {
    addDiagnostic('AMBIGUOUS_REGION', 'NODE_FILTER', index, tag, '节点标签同时匹配多个地区；请调整地区标记')
  }

  const previousIndex = firstSubscriptionTagIndex.get(tag)
  if (previousIndex !== undefined) {
    addDiagnostic('DUPLICATE_TAG', 'NODE_VALIDATE', index, tag, `订阅内部标签重复；首次出现于节点索引=${previousIndex}`)
  } else {
    firstSubscriptionTagIndex.set(tag, index)
  }
  const templateIndex = firstTemplateTagIndex.get(tag)
  if (templateIndex !== undefined) {
    addDiagnostic('TEMPLATE_TAG_CONFLICT', 'NODE_VALIDATE', index, tag, `与模板已有标签冲突；首次出现于模板 outbounds 索引=${templateIndex}`)
  }

  if (isCustom && proxy.tls?.insecure === true) {
    addDiagnostic('INSECURE_CUSTOM', 'NODE_VALIDATE', index, tag, '自建节点不能跳过证书验证')
  }
  const issues = [
    ['type', fieldIssue(proxy, 'type', 'string', '字符串', value => typeof value === 'string', 'MISSING_TYPE', 'TYPE_TYPE', 'TYPE_VALUE')],
    ['server', fieldIssue(proxy, 'server', 'string', '非空字符串', value => typeof value === 'string' && value.trim().length > 0, 'MISSING_SERVER', 'SERVER_TYPE', 'SERVER_EMPTY')],
    ['server_port', fieldIssue(proxy, 'server_port', 'number', '整数且范围为 1..65535', value => Number.isInteger(value) && value >= 1 && value <= 65535, 'MISSING_PORT', 'PORT_TYPE', 'PORT_RANGE')]
  ].filter(([, issue]) => issue)
  for (const [field, issue] of issues) {
    const numeric = issue.code === 'PORT_RANGE' && typeof proxy.server_port === 'number' ? `，实际值=${String(proxy.server_port).slice(0, 24)}` : ''
    addDiagnostic(issue.code, 'NODE_VALIDATE', index, tag,
      `${issue.reason}字段=${field}；预期类型=${issue.expected}，约束=${issue.constraint}，实际类型=${issue.actual}${numeric}`)
  }
}
if (validationErrors.length) throw new Error(formatDiagnostics(validationErrors, diagnosticStats))

// 节点域名只进入最终成品。
const customDomains = new Set()
const providerDomains = new Set()
// 逐个处理 Sub-Store 返回的 sing-box 出站。
for (const proxy of produced) {
  const tag = proxy && proxy.tag
  // 无标签的返回项无法稳定引用，忽略它。
  if (typeof tag !== 'string') continue

  const isCustom = customTags.includes(tag)
  if (!isCustom && !isProviderNode(tag)) continue

  // 地区关键词只检查 B 前缀之后的文字。
  const country = isCustom ? '' : tag.slice(2)
  const matchingRegions = isCustom ? [] : regions.filter(region => region.patterns.some(pattern => pattern.test(country)))

  // 一个名称若同时命中多个地区，无法安全决定分组，要求先修正节点标签。
  if (matchingRegions.length > 1) {
    throw new Error('节点名称同时匹配多个地区，请调整地区标记')
  }
  // 只导入能从当前识别表确定国家的 B 节点；未识别国家不会被错误塞进其他国家组。
  if (!isCustom && matchingRegions.length === 0) continue

  // 订阅节点必须具备核心出站类型、服务器地址和有效端口；核心 `check`
  // 可能不会拒绝缺少必填服务器字段的节点，因此在合成边界显式拦截。
  // 标签也必须唯一，且不能与模板中已有出站重名。
  if (typeof proxy.type !== 'string' || typeof proxy.server !== 'string' || !proxy.server.trim() ||
      !Number.isInteger(proxy.server_port) || proxy.server_port < 1 || proxy.server_port > 65535 ||
      existingTags.has(tag)) {
    throw new Error('节点类型、服务器地址、端口无效或标签重复，请检查组合订阅')
  }
  existingTags.add(tag)

  // 先按证书策略分组，再统一处理 DNS，风险节点也保留服务商解析策略。
  if (isCustom) {
    customMembers.push(tag)
  } else {
    const groupTag = proxy.tls?.insecure === true ? backupTag : `${matchingRegions[0].name}B`
    if (!groups.has(groupTag)) groups.set(groupTag, [])
    groups.get(groupTag).push(tag)
  }

  // B 使用专用组。自建仅补默认解析器，保留自带策略，不处理 IP 字面量。
  const server = proxy.server
  const isIP = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(server) || server.includes(':')
  if (!isIP && (!isCustom || !proxy.domain_resolver || proxy.domain_resolver.server === 'dns-node-bootstrap')) {
    const domains = isCustom ? customDomains : providerDomains
    domains.add(server.toLowerCase().replace(/\.$/, ''))
    proxy.domain_resolver = { server: 'dns-node-bootstrap', strategy: 'ipv4_only', timeout: '9s', disable_optimistic_cache: true }
  }
  // IP-01: 用户要求所有订阅域名节点仅使用 IPv4；尊重显式 DNS server/
  // disable_optimistic_cache 字段，仅规范其地址族选择策略。
  if (proxy.domain_resolver && typeof proxy.domain_resolver.strategy === 'string') {
    proxy.domain_resolver.strategy = 'ipv4_only'
  }
  // AI 服务默认走自建。仅为自建 VLESS 补齐 TCP 保活默认值，保留节点显式设置。
  if (isCustom && proxy.type === 'vless' && !proxy.disable_tcp_keep_alive) {
    if (proxy.tcp_keep_alive == null) proxy.tcp_keep_alive = '60s'
    if (proxy.tcp_keep_alive_interval == null) proxy.tcp_keep_alive_interval = '15s'
  }
  selected.push(proxy)
}

// 三个固定标签都必须存在。即使只剩 B 节点，也不能让 AI 服务沿用模板的直连占位。
const missingCustom = customTags.filter(tag => !customMembers.includes(tag))
if (missingCustom.length) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=GROUP_BUILD：组合订阅中的三个自建节点不完整，缺少 ${missingCustom.length} 个，拒绝生成配置`)
}
const customGroups = config.outbounds.filter(outbound => outbound && outbound.tag === '自建')
const customGroup = customGroups[0]
// 自建组须唯一且仍为模板的直连占位，校验通过后全部替换。
if (customGroups.length !== 1 || customGroup.type !== 'selector' ||
    !Array.isArray(customGroup.outbounds) || customGroup.outbounds.length !== 1 || customGroup.outbounds[0] !== '直连') {
  const actual = customGroups.map(item => `type=${actualType(item.type)},成员数=${Array.isArray(item.outbounds) ? item.outbounds.length : actualType(item.outbounds)}`).join(';') || '未找到'
  throw new Error(`平台=${diagnosticPlatform} 阶段=GROUP_BUILD：模板中的自建组不是预期的 selector 直连占位；匹配数=${customGroups.length}，实际摘要=${actual}`)
}
const autoTag = '自建自动'
if (existingTags.has(autoTag)) throw new Error('模板中已有自建自动，请使用未合成的模板')
existingTags.add(autoTag)
customGroup.outbounds = [...customTags, autoTag]
customGroup.default = customTags[0]

// 普通 B 地区组和风险备用组均只能手动选择。
function addSelector(tag, members) {
  if (existingTags.has(tag)) {
    const index = firstTemplateTagIndex.get(tag)
    throw new Error(`平台=${diagnosticPlatform} 阶段=GROUP_BUILD：模板中已有同名出站，无法创建选择组；tag=${safeTag(tag)}，模板首次位置=outbounds[${index}]`)
  }
  existingTags.add(tag)
  dynamicGroups.push({ type: 'selector', tag, outbounds: members, default: members[0] })
}
const countryGroups = []
for (const region of regions) {
  const tag = `${region.name}B`
  const members = groups.get(tag)
  if (!members?.length) continue
  addSelector(tag, members)
  countryGroups.push(tag)
}

// 将实际创建的国家组加入可选择的业务策略；规则集下载组保持只含用户指定的三个成员。
// 动态业务组要识别已按 VERSION 重命名的主代理（移动/桌面版本同一格式）。
// 保持主代理的 default=直连；只追加可选国家组。
const versionedPrimary = config.outbounds.filter(outbound =>
  typeof outbound?.tag === 'string' &&
  (outbound.tag === '主代理' || /^主代理v[0-9]+\.[0-9]+$/.test(outbound.tag)))
if (versionedPrimary.length !== 1 || versionedPrimary[0].type !== 'selector' ||
    versionedPrimary[0].default !== '直连') {
  throw new Error('模板缺少唯一且默认直连的主代理（兼容旧模板或版本化模板）')
}
const countryAwareSelectors = new Set(['GLOBAL', versionedPrimary[0].tag, 'AI服务', 'Telegram'])
for (const outbound of config.outbounds) {
  if (!countryAwareSelectors.has(outbound.tag)) continue
  outbound.outbounds = [...new Set([...outbound.outbounds, ...countryGroups])]
}

// 备用仅在主代理和漏网之鱼末尾供手动选择。跟随主代理的业务会继承用户的选择。
const backupMembers = groups.get(backupTag)
if (backupMembers?.length) {
  addSelector(backupTag, backupMembers)
  const fallback = config.outbounds.filter(item => item.tag === '漏网之鱼')
  if (fallback.length !== 1 || fallback[0].type !== 'selector' ||
      !Array.isArray(fallback[0].outbounds) || fallback[0].default !== versionedPrimary[0].tag) {
    throw new Error('缺少默认使用主代理的漏网之鱼，无法安全挂载备用组')
  }
  const primary = versionedPrimary[0]
  for (const entry of [primary, fallback[0]]) {
    if (entry.outbounds.includes(backupTag)) throw new Error('模板中已有备用组入口')
    entry.outbounds.push(backupTag)
  }

  // 阻止模板变更或节点 detour 让其他业务经中间组绕入备用路径。
  const restricted = new Set(['GLOBAL', '漏网之鱼', backupTag, ...backupMembers])
  for (const item of [...config.outbounds, ...dynamicGroups, ...selected]) {
    if (item.tag === backupTag) continue
    if (restricted.has(item.detour) || item.detour === primary.tag) throw new Error('出站 detour 不能指向备用组或其入口')
    for (const member of item.outbounds ?? []) {
      if (!restricted.has(member)) continue
      const manual = (item.tag === 'GLOBAL' && member === '漏网之鱼') ||
        ((item === primary || item === fallback[0]) && member === backupTag)
      if (!manual || item.type !== 'selector' || (item.default ?? item.outbounds[0]) === member) {
        throw new Error('备用组只能通过主代理或漏网之鱼手动选择')
      }
    }
  }
}

// 仅从“自建”手选启用。保留原三条手动线路和默认项，限制频繁切换。
dynamicGroups.push({
  type: 'urltest', tag: autoTag, outbounds: [...customTags],
  url: 'https://www.gstatic.com/generate_204', interval: '3m', tolerance: 80,
  idle_timeout: '15m', interrupt_exist_connections: false
})

// 指定 domain_resolver 后核心直接查单个 transport。通过仅本机的 TCP 入站
// 重新进入 DNS 规则，在同一次拨号中依次尝试直连 DoH，不依赖主代理。
if (providerDomains.size || customDomains.size) {
  const inbound = ['node-dns-in']
  const loop = '127.0.0.1'
  const port = 41053
  const first = config.dns?.rules?.[0]
  const reject = config.route?.rules?.[0]
  if (first?.query_type !== 'AAAA' || first.action !== 'predefined' || first.rcode !== 'NOERROR' ||
      reject?.ip_version !== 6 || reject.action !== 'reject' ||
      !Array.isArray(config.inbounds) || !Array.isArray(config.dns.servers) ||
      config.inbounds.some(x => x.tag === inbound[0] || x.listen_port === port) ||
      config.dns.servers.some(x => x.tag?.startsWith('dns-node-'))) {
    throw new Error('节点解析入口冲突或模板过旧，请更新配置模板')
  }
  config.inbounds.push({ type: 'direct', tag: inbound[0], listen: loop, listen_port: port, network: 'tcp' })
  config.route.rules.splice(1, 0, { inbound, action: 'hijack-dns' })
  config.dns.servers.push({ type: 'tcp', tag: 'dns-node-bootstrap', server: loop, server_port: port })
  const rules = []
  function addChain(match, servers) {
    for (const server of servers) {
      const upstream = config.dns.servers.find(item => item.tag === server)
      if (upstream?.type !== 'https' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(upstream.server) ||
          upstream.detour || !upstream.tls?.enabled || upstream.tls.insecure) {
        throw new Error('节点引导解析需要三台 B 专用或两台自建直连加密 DNS，且必须验证证书')
      }
      const tag = 'node-' + server
      rules.push(
        { ...match, action: 'evaluate', server, tag, timeout: '2500ms', disable_optimistic_cache: true, remove_client_subnet: true },
        { match_response: tag, response_rcode: 'NOERROR', ip_cidr: ['0.0.0.0/0'], action: 'respond' }
      )
    }
    if (!match.inbound) {
      // 拨号不能使用无地址的答案。普通 B 查询则在后备也无地址时保留首选的原始否定应答和 SOA。
      rules.push({ ...match, inbound, action: 'predefined', rcode: 'SERVFAIL' })
      rules.push({ match_response: 'node-dns-provider-1', action: 'respond' })
    }
    // 失败也在此终止，禁止落到普通网站 DNS。
    rules.push({ ...match, action: 'predefined', rcode: 'SERVFAIL' })
  }
  if (providerDomains.size) {
    addChain({ domain: [...providerDomains], query_type: 'A' }, ['dns-provider-1', 'dns-provider-2', 'dns-provider-3'])
  }
  if (customDomains.size) {
    for (const [tag, server, server_name] of [
      ['dns-node-ali', '223.5.5.5', 'dns.alidns.com'], ['dns-node-tencent', '1.12.12.12', 'doh.pub']
    ]) {
      config.dns.servers.push({ type: 'https', tag, server, path: '/dns-query', tls: { enabled: true, server_name } })
    }
    addChain({ inbound, domain: [...customDomains], query_type: 'A' }, ['dns-node-ali', 'dns-node-tencent'])
  }
  rules.push({ inbound, action: 'predefined', rcode: 'REFUSED' })
  // AAAA 已由首条规则本地空答。其他普通 B 查询仍保持专用解析。
  if (providerDomains.size) {
    rules.push({ domain: [...providerDomains], action: 'route', server: 'dns-provider-1', disable_optimistic_cache: true })
  }
  config.dns.rules.splice(1, 0, ...rules)
}
// 把国家组、备用组及筛选出的订阅节点追加到模板。
config.outbounds.push(...dynamicGroups, ...selected)
// 模板残留或其它节点的 detour 也不能把已停用的 A 带回成品。
const retired = tag => typeof tag === 'string' && (tag.startsWith('A-') ||
  tag === '⚠️ A 备用（跳过证书验证）' ||
  regions.some(region => tag === region.name + 'A' || tag === region.name + '1'))
if (config.outbounds.some(item => [item.tag, item.default, item.detour, ...(item.outbounds ?? [])].some(retired))) {
  throw new Error('仍有出站引用已停用的 A 服务商，请更新模板或检查 B 与自建节点的 detour')
}
// Sub-Store 读取被赋值回 $content 的文本作为本脚本输出。
const skippedSummary = Object.entries(diagnosticStats.skipped).map(([reason, count]) => `${reason}:${count}`).join(',') || '无'
const regionSummary = Object.entries(diagnosticStats.regions).map(([region, count]) => `${region}:${count}`).join(',')
try {
  $content = JSON.stringify(config, null, 2)
} catch (error) {
  throw new Error(`平台=${diagnosticPlatform} 阶段=OUTPUT_VALIDATE：配置 JSON 序列化失败（异常类型=${error?.name || 'Error'}）；原始异常已省略`)
}
if (typeof console !== 'undefined' && typeof console.info === 'function') {
  // 成功日志只含汇总计数和筛选跳过原因，不序列化任何节点字段。
  console.info(`[SubStore诊断] 平台=${diagnosticPlatform} 阶段=完成 组合订阅=${collectionName} 总节点=${diagnosticStats.total} B=${diagnosticStats.b} 自建=${diagnosticStats.custom} 地区节点={${regionSummary}} 正常跳过={${skippedSummary}}`)
}
