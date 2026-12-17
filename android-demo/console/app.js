(function () {
'use strict';

var HMI_CATALOG = 'https://luckplusone.cfifa.com/a2ui/hmi/catalog.json';
var OPERATIONS = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'];
var HMI_ALLOWED = ['HmiScreen', 'HmiAsset', 'HmiText', 'HmiHotspot', 'HmiPanel', 'HmiSpeedometer', 'HmiStatusBar',
  'HmiNavInstruction', 'HmiRouteInfo', 'HmiMapButtons', 'HmiZoomControl', 'HmiRouteProgress', 'HmiControlBar'];
var HMI_SLOT_NAMES = {
  status: '状态栏', hud: 'HUD 卡片', gauge: '时速表', buttons: '地图按钮', dash: '车控栏',
  nav: '导航指引', route: '路线信息', zoom: '缩放控件', progress: '路线进度'
};

function $(id) { return document.getElementById(id); }

var ui = {
  pillService: $('pillService'), pillModel: $('pillModel'), pillClients: $('pillClients'), pillPush: $('pillPush'),
  copySseTop: $('copySseTop'), openHelp: $('openHelp'),
  prompt: $('prompt'), promptCount: $('promptCount'),
  chipsHmi: $('chipsHmi'),
  hmiModelRow: $('hmiModelRow'), hmiUseModel: $('hmiUseModel'),
  hmiIntentRow: $('hmiIntentRow'), hmiIntent: $('hmiIntent'),
  simRow: $('simRow'), simPreset: $('simPreset'), simAt: $('simAt'), simSeed: $('simSeed'),
  hmiBar: $('hmiBar'), hmiArch: $('hmiArch'), hmiSlots: $('hmiSlots'), hmiNote: $('hmiNote'),
  hmiModelInfo: $('hmiModelInfo'), hmiModelHead: $('hmiModelHead'), hmiModelLines: $('hmiModelLines'),
  hmiModelMore: $('hmiModelMore'),
  hmiIntentInfo: $('hmiIntentInfo'), hmiIntentHead: $('hmiIntentHead'), hmiIntentEvidence: $('hmiIntentEvidence'),
  agentBox: $('agentBox'), agentRequest: $('agentRequest'), agentClear: $('agentClear'),
  agentCount: $('agentCount'), agentList: $('agentList'),
  editorKind: $('editorKind'), pushNote: $('pushNote'), hmiViewerRow: $('hmiViewerRow'),
  stageTitle: $('stageTitle'), stageNote: $('stageNote'), hmiBadge: $('hmiBadge'),
  phoneFrame: $('phoneFrame'), phoneTitle: $('phoneTitle'), phoneSub: $('phoneSub'),
  generate: $('generate'), generateIcon: $('generateIcon'), generateLabel: $('generateLabel'),
  genStatus: $('genStatus'), genText: $('genText'), genTimer: $('genTimer'),
  resultCard: $('resultCard'), resultTitle: $('resultTitle'), resultProvider: $('resultProvider'),
  resultSummary: $('resultSummary'), resultMs: $('resultMs'), resultCount: $('resultCount'), resultWarnings: $('resultWarnings'),
  historyList: $('historyList'), clearHistory: $('clearHistory'),
  phoneTime: $('phoneTime'), phoneLive: $('phoneLive'), surface: $('surface'),
  statMessages: $('statMessages'), statComponents: $('statComponents'), statErrorsWrap: $('statErrorsWrap'),
  statErrors: $('statErrors'), statClients: $('statClients'),
  copyJson: $('copyJson'), downloadJson: $('downloadJson'),
  editorShell: $('editorShell'), gutter: $('gutter'), editor: $('editor'), editorCount: $('editorCount'),
  valState: $('valState'), valCount: $('valCount'), valToggle: $('valToggle'), valList: $('valList'),
  pushClients: $('pushClients'), pushTitle: $('pushTitle'), pushDelay: $('pushDelay'), push: $('push'),
  pushCount: $('pushCount'), sseUrl: $('sseUrl'), copySse: $('copySse'),
  toastHost: $('toastHost'), helpModal: $('helpModal')
};

var state = {
  messages: [],
  scene: null,
  parseError: null,
  validation: null,
  clients: 0,
  useModel: false,
  intentMode: true,
  simPreset: '',
  sessionId: '',
  simPresetsLoaded: false,
  simInputsWired: false,
  simControls: [],
  hmi: null,
  generating: false,
  history: [],
  valExpanded: false,
  statusWarned: false,
  statusBusy: false,
  validateSeq: 0,
  parseTimer: null,
  validateTimer: null,
  demoLoaded: false,
  lastPushLocal: null,
  agentItems: [],
  agentPending: 0,
  agentWorking: 0,
  agentBusy: false
};

function isObj(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function clone(value) {
  if (value === undefined || value === null) return value;
  return JSON.parse(JSON.stringify(value));
}

function make(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clearNode(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

function setPill(element, tone, value) {
  if (!element) return;
  element.classList.remove('ok', 'warn', 'bad');
  if (tone) element.classList.add(tone);
  var valueNode = element.querySelector('.value');
  if (valueNode) valueNode.textContent = value;
}

function updatePhoneTime() {
  var text = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (ui.phoneTime) ui.phoneTime.textContent = text;
}

function updatePromptCount() {
  if (ui.promptCount) ui.promptCount.textContent = ui.prompt.value.length + ' / 4000';
}

function setClients(count) {
  var n = Number(count);
  if (!isFinite(n) || n < 0) n = 0;
  state.clients = n;
  if (ui.statClients) ui.statClients.textContent = String(n);
  if (ui.pushClients) {
    ui.pushClients.className = 'clients ' + (n > 0 ? 'on' : 'off');
    ui.pushClients.textContent = n > 0 ? n + ' 台在线' : '0 台 · 先连接 App';
  }
  if (ui.phoneLive) {
    ui.phoneLive.className = 'live-chip' + (n > 0 ? ' active' : '');
    ui.phoneLive.replaceChildren(make('i'), document.createTextNode(n > 0 ? 'LIVE' : 'PREVIEW'));
  }
}

function toast(kind, text, sub) {
  if (!ui.toastHost) return;
  while (ui.toastHost.children.length >= 3) {
    ui.toastHost.removeChild(ui.toastHost.firstChild);
  }
  var item = make('div', 'toast ' + kind);
  var mark = kind === 'success' ? '✓' : kind === 'warn' ? '!' : kind === 'error' ? '✕' : 'i';
  item.appendChild(make('div', 'ico', mark));
  var body = make('div');
  var txt = make('div', 'txt', text);
  if (sub) txt.appendChild(make('span', 'sub', sub));
  body.appendChild(txt);
  item.appendChild(body);
  ui.toastHost.appendChild(item);
  var life = kind === 'error' ? 5200 : 3800;
  setTimeout(function () {
    item.classList.add('out');
    setTimeout(function () {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 240);
  }, life);
}

function copyText(text, label) {
  text = String(text || '');
  if (!text) {
    toast('warn', '没有可复制的内容');
    return;
  }
  var done = function () {
    var preview = text.length > 120 ? text.slice(0, 116) + '…' : text;
    toast('success', label || '已复制', preview);
  };
  var fallback = function () {
    var area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
    document.body.removeChild(area);
    if (ok) done();
    else toast('error', '复制失败', '浏览器拒绝了剪贴板操作');
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else {
    fallback();
  }
}

function pointerTokens(path) {
  var raw = String(path === undefined || path === null ? '' : path).trim();
  if (!raw || raw === '/') return [];
  return raw.split('/').filter(function (part) { return part.length > 0; }).map(function (part) {
    return part.replace(/~1/g, '/').replace(/~0/g, '~');
  });
}

function readPath(path, data) {
  var tokens = pointerTokens(path);
  var current = data;
  for (var index = 0; index < tokens.length; index += 1) {
    var token = tokens[index];
    if (isObj(current)) {
      if (!hasOwn(current, token)) return null;
      current = current[token];
    } else if (Array.isArray(current)) {
      if (!/^\d+$/.test(token)) return null;
      var arrayIndex = parseInt(token, 10);
      if (arrayIndex < 0 || arrayIndex >= current.length) return null;
      current = current[arrayIndex];
    } else {
      return null;
    }
  }
  return current === undefined ? null : current;
}

function pathLookup(path, data, root) {
  var local = readPath(path, data);
  if (local !== null && local !== undefined) return local;
  if (data !== root) return readPath(path, root);
  return null;
}

function setPathData(root, path, value) {
  var tokens = pointerTokens(path);
  if (!tokens.length) return;
  var current = root;
  for (var index = 0; index < tokens.length - 1; index += 1) {
    var token = tokens[index];
    if (Array.isArray(current) && /^\d+$/.test(token)) {
      var at = parseInt(token, 10);
      if (!isObj(current[at]) && !Array.isArray(current[at])) current[at] = {};
      current = current[at];
    } else if (isObj(current)) {
      if (!isObj(current[token]) && !Array.isArray(current[token])) current[token] = {};
      current = current[token];
    } else {
      return;
    }
  }
  var leaf = tokens[tokens.length - 1];
  if (value === undefined || value === null) {
    if (Array.isArray(current) && /^\d+$/.test(leaf)) current.splice(parseInt(leaf, 10), 1);
    else if (isObj(current)) delete current[leaf];
  } else {
    var next = isObj(value) || Array.isArray(value) ? clone(value) : value;
    if (Array.isArray(current) && /^\d+$/.test(leaf)) current[parseInt(leaf, 10)] = next;
    else if (isObj(current)) current[leaf] = next;
  }
}

function removePathData(root, path) {
  var tokens = pointerTokens(path);
  if (!tokens.length) return;
  var current = root;
  for (var index = 0; index < tokens.length - 1; index += 1) {
    var token = tokens[index];
    if (isObj(current)) {
      if (!hasOwn(current, token)) return;
      current = current[token];
    } else if (Array.isArray(current) && /^\d+$/.test(token)) {
      current = current[parseInt(token, 10)];
    } else {
      return;
    }
  }
  var leaf = tokens[tokens.length - 1];
  if (Array.isArray(current) && /^\d+$/.test(leaf)) current.splice(parseInt(leaf, 10), 1);
  else if (isObj(current)) delete current[leaf];
}


function newSurface(id, catalogId) {
  return { id: id, catalogId: catalogId || '', components: {}, data: {} };
}

function computeScene(messages) {
  var surfaces = new Map();
  if (!Array.isArray(messages)) return null;
  messages.forEach(function (message) {
    if (!isObj(message)) return;
    if (isObj(message.createSurface)) {
      var id = String(message.createSurface.surfaceId || '');
      if (id) surfaces.set(id, newSurface(id, message.createSurface.catalogId));
      return;
    }
    if (isObj(message.updateComponents)) {
      var update = message.updateComponents;
      var surfaceId = String(update.surfaceId || '');
      if (!surfaceId) return;
      var surface = surfaces.get(surfaceId);
      if (!surface) {
        surface = newSurface(surfaceId, '');
        surfaces.set(surfaceId, surface);
      }
      if (Array.isArray(update.components)) {
        update.components.forEach(function (component) {
          if (isObj(component) && typeof component.id === 'string') {
            surface.components[component.id] = component;
          }
        });
      }
      return;
    }
    if (isObj(message.updateDataModel)) {
      var dataUpdate = message.updateDataModel;
      var dataSurfaceId = String(dataUpdate.surfaceId || '');
      if (!dataSurfaceId) return;
      var dataSurface = surfaces.get(dataSurfaceId);
      if (!dataSurface) {
        dataSurface = newSurface(dataSurfaceId, '');
        surfaces.set(dataSurfaceId, dataSurface);
      }
      var path = hasOwn(dataUpdate, 'path') ? dataUpdate.path : '/';
      var value = hasOwn(dataUpdate, 'value') ? dataUpdate.value : null;
      if (!path || pointerTokens(path).length === 0) {
        dataSurface.data = isObj(value) ? clone(value) : {};
      } else if (value === null || value === undefined) {
        removePathData(dataSurface.data, path);
      } else {
        setPathData(dataSurface.data, path, value);
      }
      return;
    }
    if (isObj(message.deleteSurface)) {
      surfaces.delete(String(message.deleteSurface.surfaceId || ''));
    }
  });
  var list = [];
  surfaces.forEach(function (surface) { list.push(surface); });
  if (!list.length) return null;
  for (var index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].components.root) return list[index];
  }
  return list[list.length - 1];
}

function quickValidate(messages) {
  var errors = [];
  var warnings = [];
  var allowed = HMI_ALLOWED;
  var catalog = HMI_CATALOG;
  if (!Array.isArray(messages) || !messages.length) {
    return { errors: ['messages 必须是非空数组'], warnings: warnings };
  }
  var created = {};
  var surfaces = {};
  var components = {};
  messages.forEach(function (message, index) {
    var label = '第 ' + (index + 1) + ' 条消息';
    if (!isObj(message)) {
      errors.push(label + ' 不是 JSON 对象');
      return;
    }
    if (message.version !== 'v0.9') errors.push(label + ' 的 version 必须是 "v0.9"');
    var ops = OPERATIONS.filter(function (op) { return hasOwn(message, op); });
    if (ops.length !== 1) {
      errors.push(label + ' 必须且只能包含一个操作，当前为 ' + (ops.join(', ') || '无'));
      if (!ops.length) return;
    }
    var op = ops[0];
    var body = message[op];
    if (!isObj(body)) {
      errors.push(label + ' 的 ' + op + ' 必须是对象');
      return;
    }
    var surfaceId = typeof body.surfaceId === 'string' ? body.surfaceId.trim() : '';
    if (!surfaceId) {
      errors.push(label + ' 缺少 surfaceId');
    } else {
      surfaces[surfaceId] = true;
    }
    if (op === 'createSurface') {
      if (index !== 0) errors.push('createSurface 必须是第一条消息');
      if (created[surfaceId]) errors.push('重复的 createSurface: ' + surfaceId);
      created[surfaceId] = true;
      if (body.catalogId !== catalog) errors.push('catalogId 必须为 ' + catalog);
      return;
    }
    if (op === 'updateComponents') {
      if (!created[surfaceId]) errors.push(label + ' 在 createSurface 之前更新了组件');
      if (!Array.isArray(body.components) || !body.components.length) {
        errors.push(label + ' 的 components 必须是非空数组');
        return;
      }
      var seen = {};
      body.components.forEach(function (item, itemIndex) {
        var where = label + ' 第 ' + (itemIndex + 1) + ' 个组件';
        if (!isObj(item)) {
          errors.push(where + ' 不是对象');
          return;
        }
        if (typeof item.id !== 'string' || !item.id.trim()) {
          errors.push(where + ' 缺少 id');
          return;
        }
        if (seen[item.id]) errors.push(label + ' 内组件 id 重复: ' + item.id);
        seen[item.id] = true;
        if (allowed.indexOf(item.component) < 0) {
          errors.push(where + ' 使用了不支持的组件: ' + String(item.component || '无')
            + '（车机场景请用 HMI catalog）');
        }
        components[item.id] = item;
      });
      return;
    }
    if (op === 'updateDataModel') {
      if (!created[surfaceId]) errors.push(label + ' 在 createSurface 之前更新了数据');
      if (hasOwn(body, 'path') && (typeof body.path !== 'string' || (body.path !== '/' && body.path.charAt(0) !== '/'))) {
        errors.push(label + ' 的 path 必须是 JSON Pointer（以 / 开头）');
      }
      if (!hasOwn(body, 'value')) warnings.push(label + ' 没有 value，将被视为删除该路径');
      return;
    }
    if (op === 'deleteSurface') created[surfaceId] = false;
  });
  if (Object.keys(surfaces).length > 1) {
    errors.push('一次只能生成一个 surface，当前为: ' + Object.keys(surfaces).sort().join(', '));
  }
  if (!components.root) {
    errors.push('最终组件树缺少 id="root" 的根组件');
  } else {
    var visited = {};
    var missing = {};
    var stack = ['root'];
    while (stack.length) {
      var id = stack.pop();
      if (visited[id]) continue;
      visited[id] = true;
      var node = components[id];
      if (!node) { missing[id] = true; continue; }
      if (Array.isArray(node.children)) {
        node.children.forEach(function (ref) {
          if (typeof ref === 'string') stack.push(ref);
        });
      } else if (isObj(node.children) && typeof node.children.componentId === 'string') {
        stack.push(node.children.componentId);
      }
      if (node.component === 'List' && typeof node.componentId === 'string') stack.push(node.componentId);
      if (typeof node.child === 'string') stack.push(node.child);
    }
    var missingIds = Object.keys(missing);
    if (missingIds.length) errors.push('引用了不存在的组件 id: ' + missingIds.sort().join(', '));
    var unreachable = Object.keys(components).filter(function (id) { return !visited[id]; }).sort();
    if (unreachable.length) warnings.push('存在未被 root 引用的组件: ' + unreachable.join(', '));
  }
  return { errors: errors, warnings: warnings };
}

function renderEmpty() {
  clearNode(ui.surface);
  var wrap = make('div', 'empty-state');
  var art = make('div', 'empty-art');
  art.appendChild(make('i'));
  art.appendChild(make('i'));
  art.appendChild(make('i'));
  art.appendChild(make('i'));
  wrap.appendChild(art);
  wrap.appendChild(make('div', 'empty-title', '还没有界面'));
  wrap.appendChild(make('div', 'empty-sub', '在左侧输入需求生成，或直接在右侧粘贴 A2UI JSON。也可以先看看内置的咖啡会员示例。'));
  var cta = make('button', 'empty-cta', '试试咖啡会员首页');
  cta.type = 'button';
  cta.addEventListener('click', function () { loadDemo(false); });
  wrap.appendChild(cta);
  wrap.appendChild(make('div', 'empty-foot', 'A2UI v0.9 · WEB PREVIEW'));
  ui.surface.appendChild(wrap);
}

function updateStats() {
  if (ui.statMessages) ui.statMessages.textContent = String(state.messages.length);
  var count = state.scene ? Object.keys(state.scene.components).length : 0;
  if (ui.statComponents) ui.statComponents.textContent = String(count);
  updateErrorStat();
}

function updateErrorStat() {
  var errors = 0;
  if (state.parseError) errors = 1;
  else if (state.validation && Array.isArray(state.validation.errors)) errors = state.validation.errors.length;
  if (ui.statErrors) ui.statErrors.textContent = String(errors);
  if (ui.statErrorsWrap) ui.statErrorsWrap.classList.toggle('bad', errors > 0);
}

function renderScene() {
  state.scene = computeScene(state.messages);
  renderHmiBar();
  if (!state.scene || !state.scene.components.root) {
    renderEmpty();
    updateStats();
    return;
  }
  renderHmiPreview();
  updateStats();
}

function firstArray(values) {
  for (var i = 0; i < values.length; i += 1) {
    if (Array.isArray(values[i]) && values[i].length) {
      return values[i].map(function (item) { return String(item); });
    }
  }
  return [];
}

function hmiInfo() {
  var stored = state.hmi || {};
  var root = state.scene && state.scene.components ? state.scene.components.root : null;
  var slots = firstArray([stored.slots, root && root.slots]);
  var assets = firstArray([stored.mapAssets, root && root.mapAssets]);
  return {
    name: stored.archetypeName || (root && root.archetypeName) || '车机场景',
    archetype: stored.archetype || (root && root.archetype) || '',
    variant: stored.variant || (root && root.variant) || '',
    slots: slots,
    mapAssets: assets,
    components: Number(stored.componentCount) || (state.scene ? Object.keys(state.scene.components).length : 0),
    provider: stored.provider || '',
    model: stored.model || '',
    modelScript: typeof stored.modelScript === 'string' ? stored.modelScript : '',
    attempts: Array.isArray(stored.attempts) ? stored.attempts : null,
    totalMs: Number(stored.totalMs) || 0,
    useIntent: !!stored.useIntent || (!stored.useModel && isObj(stored.intent)),
    intent: isObj(stored.intent) ? stored.intent : null,
    sceneSpec: isObj(stored.sceneSpec) ? stored.sceneSpec : null,
    resolver: isObj(stored.resolver) ? stored.resolver : null,
    geometry: isObj(stored.geometry) ? stored.geometry : null,
    sceneIssues: Array.isArray(stored.sceneIssues) ? stored.sceneIssues : null,
    sim: isObj(stored.sim) ? stored.sim : null,
    simRequested: String(stored.simRequested || '')
  };
}

function isModelProvider(provider) {
  var text = String(provider || '');
  return text.indexOf('model:') === 0 || text.indexOf('model→') === 0;
}

function modelScriptLines(script) {
  var lines = String(script || '').split(/\r?\n/).map(function (line) {
    return line.trim();
  }).filter(Boolean);
  return lines;
}

function renderHmiModel(info) {
  if (!ui.hmiModelInfo) return;
  if (!isModelProvider(info.provider)) {
    ui.hmiModelInfo.hidden = true;
    if (ui.hmiModelLines) clearNode(ui.hmiModelLines);
    if (ui.hmiModelMore) ui.hmiModelMore.textContent = '';
    return;
  }
  var attempts = info.attempts ? ' · 尝试 ' + info.attempts.length + ' 次' : '';
  if (ui.hmiModelHead) {
    ui.hmiModelHead.textContent = (info.provider === 'model→fallback' ? '模型写块失败 · 服务端已纠偏 · ' : '模型写块 · ')
      + (info.model || '未知模型') + ' · ' + (info.totalMs || 0) + ' ms' + attempts;
  }
  var lines = modelScriptLines(info.modelScript);
  if (ui.hmiModelLines) {
    clearNode(ui.hmiModelLines);
    if (!lines.length) {
      ui.hmiModelLines.appendChild(document.createTextNode('（模型没有回传块脚本）'));
    } else {
      lines.slice(0, 6).forEach(function (line) {
        ui.hmiModelLines.appendChild(make('div', null, line));
      });
    }
  }
  if (ui.hmiModelMore) {
    ui.hmiModelMore.textContent = lines.length > 6 ? '还有 ' + (lines.length - 6) + ' 行模型写的块未显示' : '';
  }
  ui.hmiModelInfo.hidden = false;
}

function simNumber(value, unit) {
  if (value === undefined || value === null || value === '') return '—';
  return String(value) + (unit || '');
}

function simSummaryText(info) {
  /* 预览区那一行模拟摘要：时钟 · 车速 · 电量 · 卡片 +N（来自 hmi-cli.ts 的 sim 摘要） */
  var sim = info.sim;
  var requested = info.simRequested || '';
  if (!sim && !requested) return '';
  var preset = (sim && sim.preset) || requested;
  if (!sim) {
    return '模拟车况 ' + preset + '：模拟器未就绪（后台只把 --sim 拼进 CLI 参数，没有 sim 摘要）';
  }
  var ran = (sim.simSec === undefined || sim.simSec === null) ? '' : ' · 已跑 ' + sim.simSec + ' 秒';
  return '模拟车况 ' + preset + ran + '：时钟 ' + simNumber(sim.clock, '')
    + ' · 车速 ' + simNumber(sim.speed, ' km/h')
    + ' · 电量 ' + simNumber(sim.soc, '%')
    + ' · 卡片 +' + simNumber(sim.cardsAdded, '');
}

function resolverTierLabel(tier) {
  if (tier === 'library') return '第一层 · 参考库命中';
  if (tier === 'inference') return '第二层 · 推理锚定库屏';
  if (tier === 'fallback') return '第三层 · 兜底版面';
  return String(tier || '参考库');
}

function renderHmiIntent(info) {
  if (!ui.hmiIntentInfo) return;
  var intent = info.intent;
  var resolver = info.resolver;
  if (!intent && resolver) {
    var meta = resolver || {};
    var tier = String(meta.tier || '');
    var confidence = Number(meta.confidence);
    var evidence = Array.isArray(meta.evidence) ? meta.evidence.map(function (item) { return String(item); }) : [];
    var reasons = Array.isArray(meta.reasons) ? meta.reasons.map(function (item) { return String(item); }) : [];
    var context = isObj(meta.context) ? meta.context : null;
    var contextText = '';
    if (context) {
      var followup = isObj(context.followup) ? context.followup : null;
      contextText = ' · 上下文 ' + (context.windowSize || 0) + ' 轮'
        + (followup ? ' · 已解析「' + followup.picked + '」← 上一屏「' + (followup.fromScreen || '—') + '」' : '');
    }
    if (ui.hmiIntentHead) {
      ui.hmiIntentHead.textContent = resolverTierLabel(tier)
        + ' · 屏「' + (meta.screen || '临时版面') + '」'
        + ' · 置信度 ' + (isFinite(confidence) ? confidence.toFixed(2) : '—')
        + ' · 证据 ' + evidence.length + ' 条'
        + (meta.degraded ? ' · 已降级' : '')
        + contextText;
    }
    if (ui.hmiIntentEvidence) {
      clearNode(ui.hmiIntentEvidence);
      if (!evidence.length && !reasons.length) {
        ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line', '没有命中证据：按参考库默认版面出画面'));
      } else {
        evidence.slice(0, 6).forEach(function (line) {
          ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line', line));
        });
        if (evidence.length > 6) {
          ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line more', '还有 ' + (evidence.length - 6) + ' 条证据未显示'));
        }
        reasons.slice(0, 3).forEach(function (line) {
          ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line more', line));
        });
      }
    }
    ui.hmiIntentInfo.hidden = false;
    return;
  }
  if (!intent) {
    ui.hmiIntentInfo.hidden = true;
    if (ui.hmiIntentHead) ui.hmiIntentHead.textContent = '';
    if (ui.hmiIntentEvidence) clearNode(ui.hmiIntentEvidence);
    return;
  }
  var confidence = Number(intent.confidence);
  var evidence = Array.isArray(intent.evidence)
    ? intent.evidence.map(function (item) { return String(item); })
    : [];
  var geometry = info.geometry || {};
  var geometryErrors = Array.isArray(geometry.errors) ? geometry.errors.length : 0;
  var geometryWarnings = Array.isArray(geometry.warnings) ? geometry.warnings.length : 0;
  if (ui.hmiIntentHead) {
    ui.hmiIntentHead.textContent = '意图置信度 ' + (isFinite(confidence) ? confidence.toFixed(2) : '—')
      + ' · 证据 ' + evidence.length + ' 条'
      + ' · 几何 ' + (geometry.ok === false ? '未通过' : '通过')
      + '（错误 ' + geometryErrors + ' / 提示 ' + geometryWarnings + '）';
  }
  if (ui.hmiIntentEvidence) {
    clearNode(ui.hmiIntentEvidence);
    if (!evidence.length) {
      ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line', '没有命中证据：按原型默认值出画面'));
    } else {
      evidence.slice(0, 6).forEach(function (line) {
        ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line', line));
      });
      if (evidence.length > 6) {
        ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line more', '还有 ' + (evidence.length - 6) + ' 条证据未显示'));
      }
    }
  }
  ui.hmiIntentInfo.hidden = false;
}

function renderHmiBar() {
  if (!ui.hmiBar) return;
  ui.hmiBar.hidden = false;
  var info = hmiInfo();
  if (ui.hmiArch) {
    ui.hmiArch.textContent = info.name;
    ui.hmiArch.title = (info.archetype || 'hmi') + ' · ' + (info.variant || '未标注') + ' · 1920×1200';
  }
  if (ui.hmiSlots) {
    clearNode(ui.hmiSlots);
    info.slots.forEach(function (slot) {
      ui.hmiSlots.appendChild(make('span', 'hmi-slot', slot));
    });
    info.mapAssets.forEach(function (asset) {
      ui.hmiSlots.appendChild(make('span', 'hmi-slot asset', asset));
    });
    if (!info.slots.length && !info.mapAssets.length) {
      ui.hmiSlots.appendChild(make('span', 'hmi-slot', '无槽位标注'));
    }
  }
  if (ui.hmiNote) {
    var source = isModelProvider(info.provider)
      ? (info.provider === 'model→fallback' ? '模型写块失败 · 服务端纠偏 ' : '模型写块 ')
        + (info.model || '未知模型') + ' · ' + (info.totalMs || 0) + ' ms'
      : '服务端直接组装（hmi-composer）';
    if (info.provider === 'resolver') source = '参考库检索（' + resolverTierLabel(info.resolver && info.resolver.tier) + '）';
    else if (info.provider === 'intent-compiler') source = '意图层 → SceneSpec 确定性编译';
    else if (info.provider === 'scene-spec-compiler') source = 'SceneSpec 确定性编译';
    ui.hmiNote.textContent = '原型 ' + (info.archetype || '—') + ' · 变体 ' + (info.variant || '—')
      + ' · ' + info.components + ' 个组件 · ' + state.messages.length + ' 条消息'
      + ' · ' + source
      + ' · App 端由 HmiViewerActivity（WebView）承接画面';
  }
  renderHmiModel(info);
  renderHmiIntent(info);
}

// ---------------------------------------------------------------- 车机真画面预览
// 以前这里画一排「槽位」虚线框（slot 名字 + 中文名），看着像没做出来的示意稿。
// 现在把同一份消息交给 demo 工程自己的渲染层：iframe 里是 Vite 5173 上的 HMI 画面
// （同一套 Hmi* 组件、同一份素材注册表、同样的 1920×1200 等比缩放），消息经 postMessage 送进去。
var HMI_PREVIEW_BASE = 'http://127.0.0.1:5173/';
var HMI_PREVIEW_ORIGIN = 'http://127.0.0.1:5173';

// 预览页由 Vite（5173）伺服，但 iframe 用同源 srcdoc 装载：5173 与 8787 是跨域，
// cross-origin iframe 读不到 DOM 也没法互传消息。srcdoc 的 origin 就是本控制台，
// 画面照样从 5173 取。<base> 让相对路径指向 Vite，标记让 main.tsx 走预览分支。
var HMI_PREVIEW_HTML = [
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  '<title>车机画面预览</title><base href="' + HMI_PREVIEW_BASE + '" />',
  '<style>html,body{margin:0;height:100%;background:#080d16;overflow:hidden}',
  '#hmi-preview-wait{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#8fa6c6;',
  'font:13px/1.7 system-ui,-apple-system,PingFang SC,Microsoft YaHei,sans-serif}</style></head><body>',
  '<div id="root"></div>',
  '<div id="hmi-preview-wait">正在渲染车机画面…</div>',
  '<script type="module">import RefreshRuntime from "' + HMI_PREVIEW_BASE + '@react-refresh";',
  'RefreshRuntime.injectIntoGlobalHook(window);',
  'window.$RefreshReg$ = function () {};',
  'window.$RefreshSig$ = function () { return function (type) { return type; }; };',
  'window.__vite_plugin_react_preamble_installed__ = true;',
  'window.__A2UI_PREVIEW_MODE__ = true;</script>',
  '<script type="module" src="' + HMI_PREVIEW_BASE + 'src/main.tsx"></script>',
  '</body></html>'
].join('');

function hmiPreviewMessages() {
  var messages = state.messages;
  if (!Array.isArray(messages) || !messages.length) return null;
  try {
    return JSON.parse(JSON.stringify(messages));
  } catch (err) {
    return null;
  }
}

function postToPreviewFrame(messages) {
  if (!messages) return;
  var frame = ui.hmiPreviewFrame;
  if (!frame || !frame.contentWindow) return;
  try {
    frame.contentWindow.postMessage({kind: 'hmi-preview', messages: messages}, window.location.origin);
  } catch (err) {
    // 预览框还没加载完：它的 load 事件里会再送一次。
  }
}

function renderHmiPreview() {
  var info = hmiInfo();
  clearNode(ui.surface);
  var wrap = make('div', 'hmi-canvas');
  var top = make('div', 'hmi-canvas-top');
  top.appendChild(make('div', 'hmi-name', info.name));
  top.appendChild(make('span', 'hmi-tag', '1920×1200 · ' + (info.variant === '2d' ? '2D 平面' : '3D 实景')));
  if (isModelProvider(info.provider)) {
    top.appendChild(make('span', 'hmi-tag', '模型写块 · ' + (info.model || '?') + ' · ' + (info.totalMs || 0) + 'ms'));
  }
  wrap.appendChild(top);

  var frame = make('iframe');
  frame.className = 'hmi-shot-frame';
  frame.title = '车机画面（同一套 Hmi* 组件渲染）';
  frame.srcdoc = HMI_PREVIEW_HTML;
  frame.addEventListener('load', function () {
    // load 在所有 srcdoc 子资源（含 React 模块）跑完之后才触发，预览页很可能
    // 已经先发过 hmi-preview-ready。这里只补一个「待发」标记，不能把 ready 抹掉，
    // 否则 ready 先到、load 后到，消息就再也送不进 iframe（表现为一直「等待控制台送消息」）。
    ui.hmiPreviewPending = true;
    if (ui.hmiPreviewReady) sendHmiPreview(true);
  });
  ui.hmiPreviewFrame = frame;
  ui.hmiPreviewReady = false;
  ui.hmiPreviewPending = false;
  wrap.appendChild(frame);

  var simLine = simSummaryText(info);
  if (simLine) {
    var simNode = make('div', 'hmi-sim' + (info.sim ? '' : ' pending'));
    simNode.appendChild(make('b', null, 'SIM'));
    simNode.appendChild(document.createTextNode(' ' + simLine));
    wrap.appendChild(simNode);
  }

  var foot = make('div', 'hmi-foot');
  foot.appendChild(document.createTextNode(
    '上面就是车机画面本身（' + info.variant.toUpperCase() + ' 视角、' + info.components + ' 个组件），与控制台下方的消息一一对应。'
  ));
  if (!info.components) {
    foot.appendChild(document.createElement('br'));
    foot.appendChild(document.createTextNode('这份场景没有可渲染的组件。'));
  }
  if (info.mapAssets.length) {
    foot.appendChild(document.createElement('br'));
    foot.appendChild(document.createTextNode('地图素材：'));
    foot.appendChild(make('code', null, info.mapAssets.join(' / ')));
  }
  foot.appendChild(document.createElement('br'));
  foot.appendChild(document.createTextNode('iframe 由 demo 工程（Vite 5173）渲染；车机上同一份画面由 App 的 HmiViewerActivity（WebView）显示，推送走同一条 SSE。'));
  wrap.appendChild(foot);
  ui.surface.appendChild(wrap);
}

// 编辑器改消息 / 生成完 / 推送前都调这里：消息变了就把预览框里的画面同步换掉，
// 不再整块重画 iframe（不然每敲一个键都要重新加载 5173 的模块）。
function sendHmiPreview(force) {
  if (!ui.hmiPreviewFrame) return;
  var messages = hmiPreviewMessages();
  if (!messages) return;
  if (!ui.hmiPreviewReady) {
    ui.hmiPreviewPending = true;
    return;
  }
  var signature = JSON.stringify(messages);
  if (!force && signature === ui.hmiPreviewSignature) return;
  ui.hmiPreviewSignature = signature;
  postToPreviewFrame(messages);
  // 补两发：刚生成的 iframe 可能还在装模块，第一发赶在监听装好前会丢；
  // 同一份消息重复下发没有副作用（预览页按 messages 整体重画）。
  setTimeout(function () { postToPreviewFrame(messages); }, 250);
  setTimeout(function () { postToPreviewFrame(messages); }, 1200);
}

/**
 * 预览 iframe 里点了一个热区（`{kind:'hmi-preview-action', action:{name,context,...}}`）。
 *
 * 只做一件事：把动作交给 /api/sim/action。模拟器用当前快照把它换算成车控指令，
 * 成功就记进 state.simControls，再按「改了之后的快照」重新生成一次 —— 画面因此真的会变。
 * 换算不到控制域的动作（缩放、选卡片、开子场景……）只回一句原因，不动画面。
 */
function applyPreviewAction(action) {
  if (!isObj(action) || !String(action.name || '').trim()) return;
  var sim = simBody();
  var name = String(action.name).trim();
  if (!sim.preset) {
    toast('warn', '「' + name + '」没有下发',
      '模拟车况没选预设，后台就没有可改的状态：先在上面选一个（例如 city-cruise）再生成一次。');
    return;
  }
  var request = {
    preset: sim.preset,
    at: sim.at === undefined ? null : sim.at,
    seed: sim.seed === undefined ? null : sim.seed,
    controls: state.simControls.slice(),
    action: { name: name, context: isObj(action.context) ? action.context : {} }
  };
  requestJson('/api/sim/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request)
  }).then(function (payload) {
    var plan = isObj(payload.action) ? payload.action : {};
    if (plan.skipped) {
      toast('info', '「' + name + '」只改端上', plan.skipped);
      return null;
    }
    var applied = Array.isArray(payload.applied) ? payload.applied : [];
    state.simControls = mergeSimControls(state.simControls, plan.controls);
    toast('success', '热区 → 车控：' + (plan.note || name),
      (applied.length ? applied.join('；') : '（没有生效的指令）') + ' · 画面按新快照重新生成');
    return regenerateForSim();
  }).catch(function (error) {
    toast('error', '车控没下发', String(error && error.message || error));
  });
}

/** 热区改了车控之后重新生成：参数与上一次完全一样（同一个 buildGenerateBody），只是快照变了。 */
function regenerateForSim() {
  if (state.generating) return Promise.resolve(null);
  var prompt = ui.prompt ? ui.prompt.value.trim() : '';
  if (!prompt) return Promise.resolve(null);
  var body = buildGenerateBody(prompt);
  var startedAt = Date.now();
  setGenerating(true);
  var timer = setInterval(function () {
    if (ui.genTimer) ui.genTimer.textContent = ((Date.now() - startedAt) / 1000).toFixed(1) + 's';
  }, 100);
  return requestJson('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (payload) {
    applyGenerated(payload, prompt);
    return payload;
  }).catch(function (error) {
    toast('error', '重新生成失败', String(error && error.message || error));
    return null;
  }).then(function (result) {
    clearInterval(timer);
    setGenerating(false);
    return result;
  });
}

function markHmiPreviewReady() {
  ui.hmiPreviewReady = true;
  ui.hmiPreviewPending = false;
  sendHmiPreview(true);
}

window.addEventListener('message', function (event) {
  // srcdoc 的 origin 就是本控制台（8787）；5173 只是它加载组件代码的地方。
  if (!event || event.origin !== window.location.origin) return;
  var data = event.data || {};
  // 预览页的 React 挂上了、监听也装了：这时才送消息，之前送的会被丢掉。
  if (data.kind === 'hmi-preview-ready') markHmiPreviewReady();
  if (data.kind === 'hmi-preview-action') applyPreviewAction(data.action);
});


var DEMO_MESSAGES = [
  {
    "version": "v0.9",
    "createSurface": {
      "surfaceId": "fam-lib-充电地图",
      "catalogId": "https://luckplusone.cfifa.com/a2ui/hmi/catalog.json",
      "sendDataModel": true
    }
  },
  {
    "version": "v0.9",
    "updateComponents": {
      "surfaceId": "fam-lib-充电地图",
      "components": [
        {
          "id": "root",
          "component": "HmiScreen",
          "variant": "3d",
          "children": [
            "lib-充电地图-1",
            "lib-充电地图-2",
            "lib-充电地图-3",
            "lib-充电地图-4",
            "lib-充电地图-5",
            "lib-充电地图-6",
            "lib-充电地图-7",
            "lib-充电地图-8",
            "lib-充电地图-9",
            "lib-充电地图-10",
            "lib-充电地图-11",
            "lib-充电地图-12",
            "lib-充电地图-13",
            "lib-充电地图-14",
            "lib-充电地图-15",
            "lib-充电地图-16",
            "lib-充电地图-17",
            "lib-充电地图-18",
            "lib-充电地图-19",
            "lib-充电地图-20",
            "lib-充电地图-21",
            "lib-充电地图-22",
            "lib-充电地图-23",
            "lib-充电地图-24",
            "lib-充电地图-25",
            "lib-充电地图-26",
            "lib-充电地图-27",
            "lib-充电地图-28",
            "lib-充电地图-29",
            "lib-充电地图-30",
            "lib-充电地图-31",
            "lib-充电地图-32",
            "lib-充电地图-33",
            "lib-充电地图-34",
            "lib-充电地图-35",
            "lib-充电地图-36",
            "lib-充电地图-37",
            "lib-充电地图-38",
            "lib-充电地图-39",
            "lib-充电地图-40",
            "lib-充电地图-41",
            "lib-充电地图-42",
            "lib-充电地图-43",
            "lib-充电地图-44",
            "lib-充电地图-45",
            "lib-充电地图-46",
            "lib-充电地图-47",
            "lib-充电地图-48",
            "lib-充电地图-49",
            "lib-充电地图-50",
            "lib-充电地图-51",
            "lib-充电地图-52",
            "lib-充电地图-53",
            "lib-充电地图-54",
            "lib-充电地图-55",
            "lib-充电地图-56",
            "lib-充电地图-57",
            "lib-充电地图-58",
            "lib-充电地图-59",
            "lib-充电地图-60",
            "lib-充电地图-61",
            "lib-充电地图-62",
            "lib-充电地图-63",
            "lib-充电地图-64",
            "lib-充电地图-65",
            "lib-充电地图-66",
            "lib-充电地图-67",
            "lib-充电地图-68",
            "lib-充电地图-69",
            "lib-充电地图-70",
            "lib-充电地图-71",
            "lib-充电地图-72",
            "lib-充电地图-73",
            "lib-充电地图-74",
            "lib-充电地图-75",
            "lib-充电地图-76",
            "lib-充电地图-77",
            "lib-充电地图-78"
          ],
          "mapAssets": [],
          "slots": [],
          "assembly": "panel"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 0,
          "width": 1920,
          "height": 1200,
          "fill": "#070C14",
          "radius": 0,
          "id": "lib-充电地图-1"
        },
        {
          "component": "HmiText",
          "x": 72,
          "y": 26,
          "size": 26,
          "color": "#E8EEF8",
          "align": "left",
          "font": "num",
          "bold": true,
          "variant": "3d",
          "text": "10:21",
          "id": "lib-充电地图-2"
        },
        {
          "component": "HmiText",
          "x": 1560,
          "y": 26,
          "size": 20,
          "color": "#9FB0C8",
          "align": "right",
          "font": "num",
          "bold": false,
          "variant": "3d",
          "text": "5G · 84%",
          "width": 280,
          "id": "lib-充电地图-3"
        },
        {
          "component": "HmiText",
          "x": 72,
          "y": 86,
          "size": 46,
          "color": "#E8EEF8",
          "align": "left",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "充电地图",
          "id": "lib-充电地图-4"
        },
        {
          "component": "HmiText",
          "x": 72,
          "y": 148,
          "size": 22,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "地图选桩 · 空闲优先",
          "id": "lib-充电地图-5"
        },
        {
          "component": "HmiText",
          "x": 1528,
          "y": 126,
          "size": 20,
          "color": "#9FB0C8",
          "align": "right",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "行车可用",
          "width": 320,
          "id": "lib-充电地图-6"
        },
        {
          "component": "HmiText",
          "x": 1636,
          "y": 68,
          "size": 30,
          "color": "#9FB0C8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "×",
          "width": 200,
          "id": "lib-充电地图-7"
        },
        {
          "component": "HmiHotspot",
          "x": 1636,
          "y": 60,
          "width": 200,
          "height": 56,
          "variant": "3d",
          "action": {
            "event": {
              "name": "close_screen",
              "context": {}
            }
          },
          "label": "关闭",
          "id": "lib-充电地图-8"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 120,
          "y": 1108,
          "width": 240,
          "height": 64,
          "fill": "#0F1726",
          "radius": 32,
          "id": "lib-充电地图-9"
        },
        {
          "component": "HmiText",
          "x": 120,
          "y": 1126,
          "size": 22,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "车辆",
          "width": 240,
          "id": "lib-充电地图-10"
        },
        {
          "component": "HmiHotspot",
          "x": 120,
          "y": 1108,
          "width": 240,
          "height": 64,
          "variant": "3d",
          "action": {
            "event": {
              "name": "open_0",
              "context": {}
            }
          },
          "label": "车辆",
          "id": "lib-充电地图-11"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 420,
          "y": 1108,
          "width": 240,
          "height": 64,
          "fill": "#0F1726",
          "radius": 32,
          "id": "lib-充电地图-12"
        },
        {
          "component": "HmiText",
          "x": 420,
          "y": 1126,
          "size": 22,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "空调",
          "width": 240,
          "id": "lib-充电地图-13"
        },
        {
          "component": "HmiHotspot",
          "x": 420,
          "y": 1108,
          "width": 240,
          "height": 64,
          "variant": "3d",
          "action": {
            "event": {
              "name": "open_1",
              "context": {}
            }
          },
          "label": "空调",
          "id": "lib-充电地图-14"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 720,
          "y": 1108,
          "width": 240,
          "height": 64,
          "fill": "#0F1726",
          "radius": 32,
          "id": "lib-充电地图-15"
        },
        {
          "component": "HmiText",
          "x": 720,
          "y": 1126,
          "size": 22,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "座椅",
          "width": 240,
          "id": "lib-充电地图-16"
        },
        {
          "component": "HmiHotspot",
          "x": 720,
          "y": 1108,
          "width": 240,
          "height": 64,
          "variant": "3d",
          "action": {
            "event": {
              "name": "open_2",
              "context": {}
            }
          },
          "label": "座椅",
          "id": "lib-充电地图-17"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1020,
          "y": 1108,
          "width": 240,
          "height": 64,
          "fill": "#0F1726",
          "radius": 32,
          "id": "lib-充电地图-18"
        },
        {
          "component": "HmiText",
          "x": 1020,
          "y": 1126,
          "size": 22,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "媒体",
          "width": 240,
          "id": "lib-充电地图-19"
        },
        {
          "component": "HmiHotspot",
          "x": 1020,
          "y": 1108,
          "width": 240,
          "height": 64,
          "variant": "3d",
          "action": {
            "event": {
              "name": "open_3",
              "context": {}
            }
          },
          "label": "媒体",
          "id": "lib-充电地图-20"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1320,
          "y": 1108,
          "width": 240,
          "height": 64,
          "fill": "#0F1726",
          "radius": 32,
          "id": "lib-充电地图-21"
        },
        {
          "component": "HmiText",
          "x": 1320,
          "y": 1126,
          "size": 22,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "电话",
          "width": 240,
          "id": "lib-充电地图-22"
        },
        {
          "component": "HmiHotspot",
          "x": 1320,
          "y": 1108,
          "width": 240,
          "height": 64,
          "variant": "3d",
          "action": {
            "event": {
              "name": "open_4",
              "context": {}
            }
          },
          "label": "电话",
          "id": "lib-充电地图-23"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 200,
          "width": 1920,
          "height": 880,
          "fill": "#0A1420",
          "radius": 0,
          "id": "lib-充电地图-24"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 310,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-25"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 420,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-26"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 530,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-27"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 640,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-28"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 750,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-29"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 860,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-30"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 0,
          "y": 970,
          "width": 1920,
          "height": 2,
          "fill": "rgba(120,170,240,0.10)",
          "radius": 0,
          "id": "lib-充电地图-31"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 200,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-32"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 400,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-33"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 600,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-34"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 800,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-35"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1000,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-36"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1200,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-37"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1400,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-38"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1600,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-39"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1800,
          "y": 200,
          "width": 2,
          "height": 880,
          "fill": "rgba(120,170,240,0.08)",
          "radius": 0,
          "id": "lib-充电地图-40"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1196,
          "y": 406,
          "width": 28,
          "height": 28,
          "fill": "rgba(54,224,200,0.95)",
          "radius": 14,
          "id": "lib-充电地图-41"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1232,
          "y": 394,
          "width": 96,
          "height": 44,
          "fill": "rgba(8,16,32,0.92)",
          "radius": 22,
          "border": "rgba(54,224,200,0.45)",
          "id": "lib-充电地图-42"
        },
        {
          "component": "HmiText",
          "x": 1232,
          "y": 403,
          "size": 20,
          "color": "#36E0C8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "6/8",
          "width": 96,
          "id": "lib-充电地图-43"
        },
        {
          "component": "HmiHotspot",
          "x": 1186,
          "y": 390,
          "width": 170,
          "height": 60,
          "variant": "3d",
          "action": {
            "event": {
              "name": "pin_中央商场快充站",
              "context": {}
            }
          },
          "label": "中央商场快充站",
          "id": "lib-充电地图-44"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1456,
          "y": 626,
          "width": 28,
          "height": 28,
          "fill": "rgba(160,190,255,0.75)",
          "radius": 14,
          "id": "lib-充电地图-45"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1492,
          "y": 614,
          "width": 96,
          "height": 44,
          "fill": "rgba(8,16,32,0.92)",
          "radius": 22,
          "id": "lib-充电地图-46"
        },
        {
          "component": "HmiText",
          "x": 1492,
          "y": 623,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "2/4",
          "width": 96,
          "id": "lib-充电地图-47"
        },
        {
          "component": "HmiHotspot",
          "x": 1446,
          "y": 610,
          "width": 170,
          "height": 60,
          "variant": "3d",
          "action": {
            "event": {
              "name": "pin_老码头超充",
              "context": {}
            }
          },
          "label": "老码头超充",
          "id": "lib-充电地图-48"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 966,
          "y": 746,
          "width": 28,
          "height": 28,
          "fill": "rgba(160,190,255,0.75)",
          "radius": 14,
          "id": "lib-充电地图-49"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1002,
          "y": 734,
          "width": 96,
          "height": 44,
          "fill": "rgba(8,16,32,0.92)",
          "radius": 22,
          "id": "lib-充电地图-50"
        },
        {
          "component": "HmiText",
          "x": 1002,
          "y": 743,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "9/12",
          "width": 96,
          "id": "lib-充电地图-51"
        },
        {
          "component": "HmiHotspot",
          "x": 956,
          "y": 730,
          "width": 170,
          "height": 60,
          "variant": "3d",
          "action": {
            "event": {
              "name": "pin_世纪大道 P3 桩群",
              "context": {}
            }
          },
          "label": "世纪大道 P3 桩群",
          "id": "lib-充电地图-52"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1636,
          "y": 886,
          "width": 28,
          "height": 28,
          "fill": "rgba(160,190,255,0.75)",
          "radius": 14,
          "id": "lib-充电地图-53"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1672,
          "y": 874,
          "width": 96,
          "height": 44,
          "fill": "rgba(8,16,32,0.92)",
          "radius": 22,
          "id": "lib-充电地图-54"
        },
        {
          "component": "HmiText",
          "x": 1672,
          "y": 883,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "3/6",
          "width": 96,
          "id": "lib-充电地图-55"
        },
        {
          "component": "HmiHotspot",
          "x": 1626,
          "y": 870,
          "width": 170,
          "height": 60,
          "variant": "3d",
          "action": {
            "event": {
              "name": "pin_滨江公园快充",
              "context": {}
            }
          },
          "label": "滨江公园快充",
          "id": "lib-充电地图-56"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 80,
          "y": 232,
          "width": 520,
          "height": 240,
          "fill": "rgba(8,16,32,0.92)",
          "radius": 24,
          "border": "rgba(120,160,255,0.20)",
          "id": "lib-充电地图-57"
        },
        {
          "component": "HmiText",
          "x": 108,
          "y": 252,
          "size": 20,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "中央商场快充站",
          "id": "lib-充电地图-58"
        },
        {
          "component": "HmiText",
          "x": 108,
          "y": 288,
          "size": 44,
          "color": "#E8EEF8",
          "align": "left",
          "font": "num",
          "bold": true,
          "variant": "3d",
          "text": "180 米",
          "id": "lib-充电地图-59"
        },
        {
          "component": "HmiText",
          "x": 108,
          "y": 356,
          "size": 22,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "空闲 6/8 · 120 kW · 1.28 元/度",
          "id": "lib-充电地图-60"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 108,
          "y": 396,
          "width": 200,
          "height": 52,
          "fill": "rgba(54,224,200,0.16)",
          "radius": 26,
          "id": "lib-充电地图-61"
        },
        {
          "component": "HmiText",
          "x": 108,
          "y": 409,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "空闲优先",
          "width": 200,
          "id": "lib-充电地图-62"
        },
        {
          "component": "HmiHotspot",
          "x": 108,
          "y": 396,
          "width": 200,
          "height": 52,
          "variant": "3d",
          "action": {
            "event": {
              "name": "sort_free",
              "context": {}
            }
          },
          "label": "空闲优先",
          "id": "lib-充电地图-63"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 80,
          "y": 940,
          "width": 280,
          "height": 100,
          "fill": "rgba(8,16,32,0.9)",
          "radius": 18,
          "id": "lib-充电地图-64"
        },
        {
          "component": "HmiText",
          "x": 100,
          "y": 954,
          "size": 18,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "空闲桩",
          "id": "lib-充电地图-65"
        },
        {
          "component": "HmiText",
          "x": 100,
          "y": 986,
          "size": 32,
          "color": "#E8EEF8",
          "align": "left",
          "font": "num",
          "bold": true,
          "variant": "3d",
          "text": "6 / 8",
          "id": "lib-充电地图-66"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 380,
          "y": 940,
          "width": 280,
          "height": 100,
          "fill": "rgba(8,16,32,0.9)",
          "radius": 18,
          "id": "lib-充电地图-67"
        },
        {
          "component": "HmiText",
          "x": 400,
          "y": 954,
          "size": 18,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "快充功率",
          "id": "lib-充电地图-68"
        },
        {
          "component": "HmiText",
          "x": 400,
          "y": 986,
          "size": 32,
          "color": "#E8EEF8",
          "align": "left",
          "font": "num",
          "bold": true,
          "variant": "3d",
          "text": "120 kW",
          "id": "lib-充电地图-69"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 680,
          "y": 940,
          "width": 280,
          "height": 100,
          "fill": "rgba(8,16,32,0.9)",
          "radius": 18,
          "id": "lib-充电地图-70"
        },
        {
          "component": "HmiText",
          "x": 700,
          "y": 954,
          "size": 18,
          "color": "#9FB0C8",
          "align": "left",
          "font": "cn",
          "bold": false,
          "variant": "3d",
          "text": "电价",
          "id": "lib-充电地图-71"
        },
        {
          "component": "HmiText",
          "x": 700,
          "y": 986,
          "size": 32,
          "color": "#E8EEF8",
          "align": "left",
          "font": "num",
          "bold": true,
          "variant": "3d",
          "text": "1.28 元/度",
          "id": "lib-充电地图-72"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1440,
          "y": 240,
          "width": 200,
          "height": 56,
          "fill": "#0F1726",
          "radius": 28,
          "id": "lib-充电地图-73"
        },
        {
          "component": "HmiText",
          "x": 1440,
          "y": 255,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "筛选",
          "width": 200,
          "id": "lib-充电地图-74"
        },
        {
          "component": "HmiHotspot",
          "x": 1440,
          "y": 240,
          "width": 200,
          "height": 56,
          "variant": "3d",
          "action": {
            "event": {
              "name": "filter",
              "context": {}
            }
          },
          "label": "筛选",
          "id": "lib-充电地图-75"
        },
        {
          "component": "HmiPanel",
          "variant": "3d",
          "x": 1660,
          "y": 240,
          "width": 200,
          "height": 56,
          "fill": "#0F1726",
          "radius": 28,
          "id": "lib-充电地图-76"
        },
        {
          "component": "HmiText",
          "x": 1660,
          "y": 255,
          "size": 20,
          "color": "#E8EEF8",
          "align": "center",
          "font": "cn",
          "bold": true,
          "variant": "3d",
          "text": "站点列表",
          "width": 200,
          "id": "lib-充电地图-77"
        },
        {
          "component": "HmiHotspot",
          "x": 1660,
          "y": 240,
          "width": 200,
          "height": 56,
          "variant": "3d",
          "action": {
            "event": {
              "name": "station_list",
              "context": {}
            }
          },
          "label": "站点列表",
          "id": "lib-充电地图-78"
        }
      ]
    }
  },
  {
    "version": "v0.9",
    "updateDataModel": {
      "surfaceId": "fam-lib-充电地图",
      "value": {
        "title": "充电地图",
        "subtitle": "地图选桩 · 空闲优先",
        "clock": "10:21",
        "status": "5G · 84%",
        "tag": "行车可用",
        "card_title": "中央商场快充站",
        "card_value": "180 米",
        "card_sub": "空闲 6/8 · 120 kW · 1.28 元/度",
        "stats": [
          [
            "空闲桩",
            "6 / 8"
          ],
          [
            "快充功率",
            "120 kW"
          ],
          [
            "电价",
            "1.28 元/度"
          ]
        ],
        "actions": [
          [
            "筛选",
            "filter"
          ],
          [
            "站点列表",
            "station_list"
          ]
        ],
        "pins": [
          [
            "中央商场快充站",
            1210,
            420,
            "6/8",
            true
          ],
          [
            "老码头超充",
            1470,
            640,
            "2/4",
            false
          ],
          [
            "世纪大道 P3 桩群",
            980,
            760,
            "9/12",
            false
          ],
          [
            "滨江公园快充",
            1650,
            900,
            "3/6",
            false
          ]
        ]
      }
    }
  }
];

function loadDemo(quiet) {
  if (state.generating) return;
  state.messages = clone(DEMO_MESSAGES);
  ui.editor.value = JSON.stringify(state.messages, null, 2);
  ui.editorShell.classList.remove('err');
  state.parseError = null;
  updateGutter();
  parseEditor(true);
  if (ui.pushTitle) ui.pushTitle.value = '车机示例 · 充电地图';
  if (ui.resultCard) ui.resultCard.hidden = true;
  state.demoLoaded = true;
  scheduleServerValidate();
  if (!quiet) toast('info', '已载入内置示例', '本地预览，不会自动推送');
}

function updateGutter() {
  if (!ui.gutter || !ui.editor) return;
  var lines = ui.editor.value.split('\n').length;
  var fragment = document.createDocumentFragment();
  for (var index = 1; index <= lines; index += 1) {
    fragment.appendChild(make('span', null, String(index)));
  }
  ui.gutter.replaceChildren(fragment);
  ui.gutter.scrollTop = ui.editor.scrollTop;
}

function updateEditorCount() {
  var count = state.messages.length;
  if (ui.editorCount) ui.editorCount.textContent = count ? count + ' 条消息' : '0 条消息';
  if (ui.pushCount) ui.pushCount.textContent = count ? count + ' 条' : '';
}

function resetValidation(text) {
  state.validation = null;
  if (ui.valState) {
    ui.valState.className = 'val-state';
    ui.valState.replaceChildren(make('i'), document.createTextNode(text || '等待生成'));
  }
  if (ui.valCount) ui.valCount.textContent = '';
  if (ui.valList) {
    clearNode(ui.valList);
    ui.valList.style.maxHeight = '74px';
    ui.valList.appendChild(make('div', 'val-item', '输入需求并生成，或直接粘贴 A2UI 消息数组。'));
  }
  state.valExpanded = false;
  if (ui.valToggle) ui.valToggle.textContent = '详情';
  updateErrorStat();
}

function setParseError(message) {
  state.parseError = message;
  ui.editorShell.classList.add('err');
  state.validation = {
    errors: ['JSON 解析失败：' + message],
    warnings: [],
    checking: false,
    source: 'parse'
  };
  state.validateSeq += 1;
  if (ui.editorCount) ui.editorCount.textContent = '—';
  if (ui.pushCount) ui.pushCount.textContent = '';
  renderValidation();
}

function clearParseError() {
  state.parseError = null;
  ui.editorShell.classList.remove('err');
}

function normalizeMessages(parsed) {
  var messages;
  if (Array.isArray(parsed)) {
    messages = parsed;
  } else if (isObj(parsed) && Array.isArray(parsed.messages)) {
    messages = parsed.messages;
  } else if (isObj(parsed)) {
    var hasOperation = OPERATIONS.some(function (op) { return hasOwn(parsed, op); });
    if (!hasOperation && !hasOwn(parsed, 'messages')) {
      throw new Error('对象里既没有 messages 数组，也不是单条 A2UI 消息');
    }
    messages = [parsed];
  } else {
    throw new Error('顶层必须是消息数组或消息对象');
  }
  messages.forEach(function (message, index) {
    if (!isObj(message)) throw new Error('第 ' + (index + 1) + ' 条消息不是 JSON 对象');
  });
  return messages;
}

function parseEditor(skipValidate) {
  var raw = ui.editor.value.trim();
  if (state.parseTimer) {
    clearTimeout(state.parseTimer);
    state.parseTimer = null;
  }
  if (!raw) {
    state.messages = [];
    clearParseError();
    updateEditorCount();
    renderScene();
    resetValidation('等待输入');
    state.validateSeq += 1;
    return;
  }
  var parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    setParseError(error.message);
    return;
  }
  try {
    state.messages = normalizeMessages(parsed);
  } catch (error) {
    setParseError(error.message);
    return;
  }
  clearParseError();
  updateEditorCount();
  renderScene();
  var quick = quickValidate(state.messages);
  state.validation = {
    errors: quick.errors,
    warnings: quick.warnings,
    checking: false,
    source: 'local'
  };
  renderValidation();
  state.validateSeq += 1;
  if (!skipValidate) scheduleServerValidate();
}

function scheduleServerValidate() {
  if (state.validateTimer) clearTimeout(state.validateTimer);
  state.validateTimer = setTimeout(function () {
    state.validateTimer = null;
    validateServer();
  }, 650);
}

async function validateServer() {
  if (state.parseError) return;
  if (!state.messages.length) {
    resetValidation('等待输入');
    return;
  }
  var quick = quickValidate(state.messages);
  var seq = ++state.validateSeq;
  state.validation = {
    errors: quick.errors,
    warnings: quick.warnings,
    checking: true,
    source: 'local'
  };
  renderValidation();
  try {
    var response = await fetch('/api/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: state.messages })
    });
    var text = await response.text();
    var data = text ? JSON.parse(text) : {};
    if (seq !== state.validateSeq) return;
    if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status);
    state.validation = {
      errors: Array.isArray(data.errors) ? data.errors : [],
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      checking: false,
      source: 'server'
    };
    renderValidation();
  } catch (error) {
    if (seq !== state.validateSeq) return;
    state.validation = {
      errors: quick.errors,
      warnings: quick.warnings,
      checking: false,
      source: 'offline',
      offline: true
    };
    renderValidation();
  }
}

function renderValidation() {
  var validation = state.validation;
  if (!validation) {
    resetValidation('等待生成');
    return;
  }
  var errors = Array.isArray(validation.errors) ? validation.errors : [];
  var warnings = Array.isArray(validation.warnings) ? validation.warnings : [];
  var tone = 'val-state';
  var label = '等待生成';
  if (errors.length) {
    tone += ' bad';
    label = errors.length + ' 个错误';
  } else if (validation.checking) {
    tone += ' warn';
    label = '校验中…';
  } else if (warnings.length) {
    tone += ' warn';
    label = '校验通过 · ' + warnings.length + ' 条提示';
  } else if (validation.source === 'local') {
    tone += ' good';
    label = '本地校验通过';
  } else {
    tone += ' good';
    label = '校验通过';
  }
  if (validation.offline && !errors.length) {
    tone = 'val-state warn';
    label = '本地校验通过 · 服务离线';
  }
  if (ui.valState) {
    ui.valState.className = tone;
    ui.valState.replaceChildren(make('i'), document.createTextNode(label));
  }
  if (ui.valCount) {
    var countText = errors.length + ' 错误 / ' + warnings.length + ' 提示';
    if (validation.checking) countText += ' · 同步中';
    ui.valCount.textContent = countText;
  }
  if (ui.valList) {
    clearNode(ui.valList);
    var items = [];
    errors.forEach(function (message) {
      var row = make('div', 'val-item error');
      row.appendChild(make('i', null, '✕'));
      row.appendChild(document.createTextNode(String(message)));
      items.push(row);
    });
    warnings.forEach(function (message) {
      var row = make('div', 'val-item warning');
      row.appendChild(make('i', null, '!'));
      row.appendChild(document.createTextNode(String(message)));
      items.push(row);
    });
    if (!items.length && !validation.checking) {
      var ok = make('div', 'val-item ok');
      ok.appendChild(make('i', null, '✓'));
      ok.appendChild(document.createTextNode('结构校验通过，可以推送到 App。'));
      items.push(ok);
    }
    items.slice(0, 14).forEach(function (row) { ui.valList.appendChild(row); });
    ui.valList.style.maxHeight = state.valExpanded ? '220px' : '74px';
  }
  if (ui.valToggle) ui.valToggle.textContent = state.valExpanded ? '收起' : '详情';
  updateErrorStat();
}

function refreshEditorText(text) {
  ui.editor.value = text;
  updateGutter();
  parseEditor(true);
  validateServer();
}

function formatEditor() {
  var raw = ui.editor.value.trim();
  if (!raw) {
    toast('warn', '编辑器是空的');
    return;
  }
  try {
    refreshEditorText(JSON.stringify(JSON.parse(raw), null, 2));
    toast('success', 'JSON 已格式化');
  } catch (error) {
    toast('error', '格式化失败', error.message);
  }
}

function minifyEditor() {
  var raw = ui.editor.value.trim();
  if (!raw) {
    toast('warn', '编辑器是空的');
    return;
  }
  try {
    refreshEditorText(JSON.stringify(JSON.parse(raw)));
    toast('success', 'JSON 已压缩');
  } catch (error) {
    toast('error', '压缩失败', error.message);
  }
}

function clearEditor() {
  ui.editor.value = '';
  updateGutter();
  parseEditor(true);
  resetValidation('等待输入');
  toast('info', '编辑器已清空');
}

function copyJson() {
  var text = ui.editor.value.trim();
  if (!text) {
    toast('warn', '没有可复制的 JSON');
    return;
  }
  copyText(text, 'JSON 已复制');
}

function downloadJson() {
  var text = ui.editor.value.trim();
  if (!text) {
    toast('warn', '没有可下载的 JSON');
    return;
  }
  var title = ui.resultTitle && ui.resultTitle.textContent ? ui.resultTitle.textContent : 'a2ui-scene';
  var slug = String(title).replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/^-+|-+$/g, '') || 'a2ui-scene';
  var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var link = document.createElement('a');
  link.href = url;
  link.download = slug + '-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  toast('success', '已下载 JSON', link.download);
}


function shortText(text, limit) {
  var value = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!limit || value.length <= limit) return value;
  return value.slice(0, Math.max(1, limit - 1)) + '…';
}

function clockText(epochSeconds) {
  var date = new Date(Number(epochSeconds) * 1000);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}

function uptimeText(seconds) {
  var value = Math.max(0, Number(seconds) || 0);
  if (value < 60) return Math.round(value) + '秒';
  if (value < 3600) return Math.round(value / 60) + '分';
  var hours = Math.floor(value / 3600);
  var minutes = Math.round((value % 3600) / 60);
  return minutes ? hours + '时' + minutes + '分' : hours + '时';
}

async function requestJson(url, options) {
  var response = await fetch(url, options);
  var text = await response.text();
  var data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (error) {
      data = {};
    }
  }
  if (!response.ok) {
    var failure = new Error((data && data.error) || ('HTTP ' + response.status));
    failure.data = data;
    failure.status = response.status;
    throw failure;
  }
  return data;
}

function providerInfo(provider) {
  var full = String(provider || '');
  if (full.indexOf('llm:') === 0) {
    return { cls: '', label: 'AI · ' + shortText(full.slice(4), 24), full: full };
  }
  if (full === 'intent-compiler') {
    return { cls: 'local', label: '意图编译 · SceneSpec', full: full };
  }
  if (full === 'scene-spec-compiler') {
    return { cls: 'local', label: 'SceneSpec · 直接编译', full: full };
  }
  if (full === 'resolver') {
    return { cls: 'local', label: '参考库检索', full: full };
  }
  if (full === 'hmi-composer') {
    return { cls: 'local', label: '车机组装 · hmi-cli', full: full };
  }
  if (full.indexOf('model:') === 0) {
    return { cls: '', label: '模型写块 · ' + shortText(full.slice(6), 24), full: full };
  }
  if (full.indexOf('model→') === 0) {
    return { cls: 'fallback', label: '模型写块 · 已纠偏', full: full };
  }
  if (!full) return { cls: 'local', label: '未标注来源', full: 'unknown' };
  return { cls: '', label: shortText(full, 26), full: full };
}

function readSimPreset() {
  return ui.simPreset ? String(ui.simPreset.value || '').trim() : '';
}

/** 「秒数 at」/「种子 seed」：留空就是 null（与后台 sim.{at,seed} 可选一致），非整数就提示后当没填。 */
function readSimNumber(input, label) {
  if (!input) return null;
  var raw = String(input.value || '').trim();
  if (!raw) return null;
  if (!/^-?\d+$/.test(raw)) {
    toast('warn', label + ' 要的是整数', '收到 “' + raw + '”：留空表示不指定');
    return null;
  }
  return parseInt(raw, 10);
}

/**
 * 车机请求里的 sim：预设 + 可选秒数/种子 + 已经下发的车控（state.simControls）。
 * 没选预设时返回 {preset:''}，调用方据此决定要不要把 sim 塞进请求体。
 */
function simBody() {
  var preset = readSimPreset();
  var body = { preset: preset };
  if (!preset) return body;
  var at = readSimNumber(ui.simAt, '秒数 at');
  var seed = readSimNumber(ui.simSeed, '种子 seed');
  if (at !== null) body.at = at;
  if (seed !== null) body.seed = seed;
  if (state.simControls.length) body.controls = state.simControls.slice();
  return body;
}

/** 车控按 domain.key 合并：同一个属性只留最后一次的值（绝对值覆盖，重复下发也不会累加）。 */
function mergeSimControls(existing, next) {
  var map = {};
  var put = function (item) {
    if (!isObj(item) || !item.domain || !item.key) return;
    map[String(item.domain) + '.' + String(item.key)] = { domain: item.domain, key: item.key, value: item.value };
  };
  (Array.isArray(existing) ? existing : []).forEach(put);
  (Array.isArray(next) ? next : []).forEach(put);
  var out = [];
  Object.keys(map).forEach(function (key) { out.push(map[key]); });
  return out;
}

/**
 * 预设在/秒数/种子一改，之前下发的车控就不再属于这一帧画面了：清掉（提示一句，免得下次生成莫名其妙）。
 * 只在用户改这三个控件时触发，生成过程中不会误清。
 */
function wireSimInputs() {
  if (state.simInputsWired) return;
  state.simInputsWired = true;
  var reset = function (what) {
    if (!state.simControls.length) return;
    var count = state.simControls.length;
    state.simControls = [];
    toast('info', '已清空 ' + count + ' 条车控', '改了' + what + '，之前下发的车控只对原来那一帧有效：重新生成后再点热区。');
  };
  if (ui.simPreset) ui.simPreset.addEventListener('change', function () { reset('预设'); });
  if (ui.simAt) ui.simAt.addEventListener('change', function () { reset('秒数'); });
  if (ui.simSeed) ui.simSeed.addEventListener('change', function () { reset('种子'); });
}

async function loadSimPresets() {
  /* 预设清单以 demo/server/hmi-sim.ts --list --json 为准；没就绪就用 index.html 里 docs 第 3 节的那 8 个。 */
  if (state.simPresetsLoaded || !ui.simPreset) return;
  state.simPresetsLoaded = true;
  try {
    var payload = await requestJson('/api/sim/presets');
    var list = [];
    if (Array.isArray(payload)) list = payload;
    else if (payload && Array.isArray(payload.presets)) list = payload.presets;
    else if (payload && Array.isArray(payload.presets) === false && Array.isArray(payload.items)) list = payload.items;
    var known = {};
    Array.prototype.forEach.call(ui.simPreset.options, function (option) { known[option.value] = true; });
    var added = 0;
    list.forEach(function (item) {
      var name = '';
      var label = '';
      if (typeof item === 'string') {
        name = item;
        label = item;
      } else if (isObj(item)) {
        name = String(item.name || item.preset || item.id || item.key || '').trim();
        label = String(item.label || item.title || item.scene || item.description || name).trim();
      }
      if (!name || known[name]) return;
      known[name] = true;
      var option = make('option', null, label === name ? name : (name + ' · ' + label));
      option.value = name;
      ui.simPreset.appendChild(option);
      added += 1;
    });
    if (added) toast('info', '模拟车况多了 ' + added + ' 个预设', '清单来自 /api/sim/presets（demo/server/hmi-sim.ts）');
  } catch (error) {
    /* 模拟器还没实现：下拉沿用 docs 第 3 节写明的 8 个预设，不额外写第二份表 */
  }
}

function applyCarUiMode(quiet) {
  // 通用界面（Basic Catalog）已下线：这个控制台只做车机界面，所以这里没有模式分支。
  if (ui.chipsHmi) ui.chipsHmi.hidden = false;
  if (ui.hmiModelRow) ui.hmiModelRow.hidden = false;
  if (ui.hmiIntentRow) ui.hmiIntentRow.hidden = false;
  if (ui.hmiIntent) {
    ui.hmiIntent.checked = !!state.intentMode;
    ui.hmiIntent.disabled = !!state.useModel;
  }
  if (ui.simRow) ui.simRow.hidden = false;            // 「模拟车况」下拉
  if (ui.simPreset) ui.simPreset.disabled = false;
  loadSimPresets();                                   // 预设清单以模拟器为准（失败就用 docs 里那 8 个）
  wireSimInputs();                                    // at / seed / 预设一改就清掉已下发的车控
  if (ui.phoneFrame) ui.phoneFrame.classList.add('hmi');
  if (ui.stageTitle) ui.stageTitle.textContent = '车机预览';
  if (ui.stageNote) ui.stageNote.textContent = '16:10 横屏框（真实画面在 App 的 WebView 里）';
  if (ui.hmiBadge) ui.hmiBadge.hidden = false;
  if (ui.phoneTitle) ui.phoneTitle.textContent = '车机 HMI';
  if (ui.phoneSub) ui.phoneSub.textContent = '1920 × 1200 · HmiViewerActivity 承接';
  if (ui.editorKind) ui.editorKind.textContent = 'A2UI v0.9 · HMI catalog';
  if (ui.pushNote) ui.pushNote.hidden = false;
  if (ui.hmiViewerRow) ui.hmiViewerRow.hidden = false;
  if (ui.agentBox) ui.agentBox.hidden = false;      // 收件箱
  if (ui.generateLabel && !state.generating) ui.generateLabel.textContent = '组装车机场景';
  renderScene();
}

function renderWarnings(warnings) {
  if (!ui.resultWarnings) return;
  clearNode(ui.resultWarnings);
  var list = Array.isArray(warnings) ? warnings.filter(Boolean).map(String) : [];
  if (!list.length) {
    ui.resultWarnings.hidden = true;
    return;
  }
  ui.resultWarnings.hidden = false;
  list.slice(0, 5).forEach(function (text) {
    var row = make('div', 'warn-item');
    row.appendChild(make('i', null, '!'));
    row.appendChild(document.createTextNode(text));
    ui.resultWarnings.appendChild(row);
  });
  if (list.length > 5) {
    var more = make('div', 'warn-item');
    more.appendChild(make('i', null, '…'));
    more.appendChild(document.createTextNode('还有 ' + (list.length - 5) + ' 条提示'));
    ui.resultWarnings.appendChild(more);
  }
}

function renderResult(payload) {
  if (!ui.resultCard) return;
  ui.resultCard.hidden = false;
  var info = providerInfo(payload.provider);
  if (ui.resultTitle) ui.resultTitle.textContent = shortText(payload.title || '未命名场景', 46);
  if (ui.resultProvider) {
    ui.resultProvider.className = 'provider' + (info.cls ? ' ' + info.cls : '');
    ui.resultProvider.textContent = info.label;
    ui.resultProvider.title = info.full;
  }
  if (ui.resultSummary) {
    ui.resultSummary.textContent = payload.summary || '已生成 A2UI 消息，可在右侧编辑并推送。';
  }
  if (ui.resultMs) ui.resultMs.textContent = (Number(payload.elapsedMs) || 0) + ' ms';
  var count = Number(payload.messageCount) || (Array.isArray(payload.messages) ? payload.messages.length : 0);
  var components = Number(payload.componentCount) || 0;
  if (ui.resultCount) {
    ui.resultCount.textContent = count + ' 条消息' + (components ? ' · ' + components + ' 个组件' : '');
  }
  renderWarnings(payload.warnings);
}

function applyGenerated(payload, prompt) {
  var messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (!messages.length) throw new Error('生成结果中没有 messages');
  state.messages = messages;
  {
    state.hmi = {
      archetype: payload.archetype || '',
      archetypeName: payload.archetypeName || payload.title || '车机场景',
      variant: payload.variant || '',
      slots: Array.isArray(payload.slots) ? payload.slots : [],
      mapAssets: Array.isArray(payload.mapAssets) ? payload.mapAssets : [],
      componentCount: Number(payload.componentCount) || 0,
      provider: payload.provider || '',
      model: payload.model || '',
      modelScript: typeof payload.modelScript === 'string' ? payload.modelScript : '',
      attempts: Array.isArray(payload.attempts) ? payload.attempts : null,
      totalMs: Number(payload.totalMs) || 0,
      useIntent: !!payload.useIntent || (!payload.useModel && isObj(payload.intent)),
      intent: isObj(payload.intent) ? clone(payload.intent) : null,
      sceneSpec: isObj(payload.sceneSpec) ? clone(payload.sceneSpec) : null,
      resolver: isObj(payload.resolver) ? clone(payload.resolver) : null,
      geometry: isObj(payload.geometry) ? clone(payload.geometry) : null,
      sceneIssues: Array.isArray(payload.sceneIssues) ? clone(payload.sceneIssues) : null,
      sim: isObj(payload.sim) ? clone(payload.sim) : null,
      simRequested: (isObj(payload.simRequest) && String(payload.simRequest.preset || ''))
        || (isObj(payload.sim) ? String(payload.sim.preset || '') : '') || state.simPreset || ''
    };
  }
  ui.editor.value = JSON.stringify(messages, null, 2);
  updateGutter();
  parseEditor(true);
  updateEditorCount();
  validateServer();
  renderResult(payload);
  if (ui.pushTitle) ui.pushTitle.value = shortText(payload.title || '控制台场景', 60);
  state.history.unshift({
    title: payload.title || '未命名场景',
    summary: payload.summary || '',
    provider: payload.provider || 'unknown',
    kind: 'hmi',
    hmi: state.hmi ? clone(state.hmi) : null,
    count: messages.length,
    at: Date.now(),
    prompt: prompt,
    messages: clone(messages)
  });
  if (state.history.length > 8) state.history.length = 8;
  renderHistory();
}

function renderHistory() {
  if (!ui.historyList) return;
  clearNode(ui.historyList);
  if (!state.history.length) {
    ui.historyList.appendChild(make('div', 'empty-line', '还没有生成记录'));
    return;
  }
  state.history.forEach(function (item) {
    var button = make('button', 'history-item');
    button.type = 'button';
    button.title = '载入：' + (item.prompt || item.title);
    button.appendChild(make('strong', null, shortText(item.title, 48)));
    var meta = make('span');
    meta.textContent = providerInfo(item.provider).label + ' · ' + item.count + ' 条 · ' + clockText(item.at / 1000).slice(0, 5);
    button.appendChild(meta);
    button.addEventListener('click', function () {
      if (state.generating) return;
      state.messages = clone(item.messages);
      state.hmi = item.hmi ? clone(item.hmi) : null;
      ui.editor.value = JSON.stringify(state.messages, null, 2);
      updateGutter();
      parseEditor(true);
      updateEditorCount();
      validateServer();
      if (ui.pushTitle) ui.pushTitle.value = shortText(item.title, 60);
      if (ui.prompt) {
        ui.prompt.value = item.prompt || '';
        updatePromptCount();
      }
      toast('info', '已载入历史场景', item.title);
    });
    ui.historyList.appendChild(button);
  });
}

function genLabelText() {
  if (state.useModel) return '让模型写车机场景';
  return state.intentMode ? '生成车机场景' : '组装车机场景';
}

function setGenerating(active) {
  state.generating = active;
  if (ui.generate) ui.generate.disabled = active;
  if (ui.generateIcon) ui.generateIcon.textContent = active ? '⏳' : '✦';
  if (ui.genStatus) ui.genStatus.hidden = !active;
  if (active) {
    if (ui.genText) {
      ui.genText.textContent = state.useModel
        ? '本地模型正在写车机块，服务端纠偏编译…（可能要几十秒）'
        : (state.intentMode ? '正在解析意图并确定性编译…' : '正在组装车机 1920×1200 场景…');
    }
    if (ui.genTimer) ui.genTimer.textContent = '0.0s';
  }
}

function generatePromptPlaceholder() {
  return '例如：小憩 30 分钟 / 游戏暂停 / 找附近的停车场，时速 60（默认走意图层：数字、槽位、隐藏都能识别）';
}

/**
 * 车机请求体：只做车机界面，surfaceKind 固定 hmi。
 * 重新生成（热区下发车控之后）也走这一个口子，保证两次生成的参数完全一样。
 */
function buildGenerateBody(prompt) {
  var useModel = !!state.useModel;
  var body = { prompt: prompt, surfaceKind: 'hmi', intent: !useModel && !!state.intentMode };
  if (useModel) body.useModel = true;
  // 多轮上下文：同一控制台标签页复用同一个 sessionId（服务端按它记最近 5 轮）。
  if (!state.sessionId) {
    try {
      state.sessionId = window.localStorage.getItem('a2ui-console-session') || '';
    } catch (error) { state.sessionId = ''; }
    if (!state.sessionId) {
      state.sessionId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    }
    try { window.localStorage.setItem('a2ui-console-session', state.sessionId); } catch (error) { /* 隐私模式禁用 storage 就不记 */ }
  }
  body.sessionId = state.sessionId;
  var sim = simBody();
  state.simPreset = sim.preset || '';
  if (sim.preset) body.sim = sim;                    // 没有预设就不带 sim
  return body;
}

async function generateScene() {
  if (state.generating) return;
  var prompt = ui.prompt ? ui.prompt.value.trim() : '';
  if (!prompt) {
    toast('warn', '先描述一下你想要的界面', generatePromptPlaceholder());
    if (ui.prompt) ui.prompt.focus();
    return;
  }
  // 不能直接用裸 simPreset：window 上有个同名 select，会把变量顶成 [object HTMLSelectElement]。
  var simPreset = readSimPreset();
  var body = buildGenerateBody(prompt);
  var startedAt = Date.now();
  var timer = null;
  setGenerating(true);
  timer = setInterval(function () {
    if (ui.genTimer) ui.genTimer.textContent = ((Date.now() - startedAt) / 1000).toFixed(1) + 's';
  }, 100);
  try {
    var payload = await requestJson('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    applyGenerated(payload, prompt);
    var provider = providerInfo(payload.provider);
    var viaModel = isModelProvider(payload.provider);
    var modelLines = modelScriptLines(payload.modelScript).length;
    var attempts = Array.isArray(payload.attempts) ? payload.attempts.length : 0;
    var deterministic = payload.provider === 'hmi-composer'
      || payload.provider === 'intent-compiler'
      || payload.provider === 'scene-spec-compiler'
      || payload.provider === 'resolver';
    if (!deterministic && !viaModel) {
      toast('warn', '后台还是旧进程，没走车机模式',
        '返回的是 ' + (payload.provider || '未知') + '：重启控制台才会启用 surfaceKind=hmi'
        + '（python -u android-demo/server/a2ui_console_server.py --port 8787）');
    } else if (payload.provider === 'model→fallback') {
      toast('warn', '模型写的块没通过校验，服务端已纠偏',
        (payload.model || '本地模型') + ' · ' + (payload.componentCount || 0) + ' 个组件 · 模型 '
        + (payload.totalMs || 0) + ' ms' + (attempts ? ' · 尝试 ' + attempts + ' 次' : ''));
    } else if (viaModel) {
      toast('success', '模型写块完成「' + shortText(payload.archetypeName || payload.title || '车机', 22) + '」',
        (payload.model || '本地模型') + ' · ' + (payload.componentCount || 0) + ' 个组件 · 模型写了 ' + modelLines
        + ' 行 · ' + (payload.totalMs || 0) + ' ms' + (attempts ? ' · 尝试 ' + attempts + ' 次' : ''));
    } else if (payload.provider === 'resolver') {
      var resolverInfo = isObj(payload.resolver) ? payload.resolver : {};
      var resolverEvidence = Array.isArray(resolverInfo.evidence) ? resolverInfo.evidence : [];
      var resolverConfidence = Number(resolverInfo.confidence);
      var resolverGeometry = isObj(payload.geometry) ? payload.geometry : {};
      toast('success', '参考库命中「' + shortText(resolverInfo.screen || payload.archetypeName || '车机', 24) + '」',
        resolverTierLabel(resolverInfo.tier)
        + ' · 置信度 ' + (isFinite(resolverConfidence) ? resolverConfidence.toFixed(2) : '—')
        + ' · 证据 ' + resolverEvidence.length + ' 条 · ' + (payload.componentCount || 0) + ' 个组件'
        + (payload.warnings && payload.warnings.length ? ' · 提示 ' + payload.warnings.length + ' 条' : ''));
    } else if (payload.provider === 'intent-compiler') {
      var intentInfo = isObj(payload.intent) ? payload.intent : {};
      var evidence = Array.isArray(intentInfo.evidence) ? intentInfo.evidence : [];
      var geometry = isObj(payload.geometry) ? payload.geometry : {};
      var confidence = Number(intentInfo.confidence);
      var geometryErrors = Array.isArray(geometry.errors) ? geometry.errors.length : 0;
      var geometryWarnings = Array.isArray(geometry.warnings) ? geometry.warnings.length : 0;
      toast('success', '意图编译完成「' + shortText(payload.archetypeName || payload.title || '车机', 22) + '」',
        '置信度 ' + (isFinite(confidence) ? confidence.toFixed(2) : '—')
        + ' · 证据 ' + evidence.length + ' 条 · ' + (payload.componentCount || 0) + ' 个组件'
        + ' · 几何 ' + (geometry.ok === false ? '未通过' : '通过')
        + '（错误 ' + geometryErrors + ' / 提示 ' + geometryWarnings + '）');
    } else if (payload.provider === 'scene-spec-compiler') {
      toast('success', 'SceneSpec 编译完成「' + shortText(payload.archetypeName || payload.title || '车机', 22) + '」',
        (payload.componentCount || 0) + ' 个组件 · 槽位 ' + ((payload.slots || []).join('/') || '无'));
    } else {
      toast('success', '已组装车机场景「' + shortText(payload.archetypeName || payload.title || '车机', 22) + '」',
        (payload.variant === '2d' ? '2D 平面' : '3D 实景') + ' · ' + (payload.componentCount || 0)
        + ' 个组件 · 槽位 ' + ((payload.slots || []).join('/') || '无'));
    }
    var simSummary = isObj(payload.sim) ? payload.sim : null;
    if (simSummary || simPreset) {
      var simText = simSummaryText({ sim: simSummary, simRequested: simPreset });
      toast(simSummary ? 'info' : 'warn', '模拟车况 ' + ((simSummary && simSummary.preset) || simPreset), simText);
    }
  } catch (error) {
    toast('error', '车机组装失败', error.message || '未知错误');
  } finally {
    if (timer) clearInterval(timer);
    if (ui.genTimer) ui.genTimer.textContent = ((Date.now() - startedAt) / 1000).toFixed(1) + 's';
    setGenerating(false);
    if (ui.generateLabel) ui.generateLabel.textContent = genLabelText();
  }
}

function pushBlockingErrors() {
  if (state.parseError) {
    toast('error', 'JSON 解析失败', state.parseError);
    return true;
  }
  if (!state.messages.length) {
    toast('warn', '没有可推送的界面', '先生成或粘贴 A2UI 消息数组');
    return true;
  }
  var errors = state.validation && Array.isArray(state.validation.errors) ? state.validation.errors : [];
  if (errors.length) {
    toast('error', '推送前校验未通过', errors[0]);
    state.valExpanded = true;
    renderValidation();
    return true;
  }
  return false;
}

async function pushToApp() {
  if (state.pushing) return;
  if (pushBlockingErrors()) return;
  var title = (ui.pushTitle && ui.pushTitle.value.trim()) || '控制台场景';
  var delayMs = ui.pushDelay ? parseInt(ui.pushDelay.value, 10) : 160;
  if (!isFinite(delayMs)) delayMs = 160;
  state.pushing = true;
  if (ui.push) ui.push.disabled = true;
  try {
    var payload = await requestJson('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: state.messages, title: title, delayMs: delayMs })
    });
    setClients(Number(payload.clients) || 0);
    var stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setPill(ui.pillPush, 'ok', shortText(title, 16) + ' · ' + stamp);
    state.lastPushLocal = {
      title: title,
      stamp: stamp,
      at: Date.now(),
      count: Number(payload.queued) || 0,
      clients: Number(payload.clients) || 0
    };
    if (ui.pillPush) ui.pillPush.title = title + ' · ' + (state.lastPushLocal.count || 0) + ' 条 · ' + (state.lastPushLocal.clients || 0) + ' 台 App';
    if (payload.clients > 0) {
      toast('success', '已推送 ' + payload.queued + ' 条消息',
        payload.clients + ' 台 App 在线 · 间隔 ' + payload.delayMs + ' ms'
        + ' · 车机画面在 HmiViewerActivity（WebView）里');
    } else {
      toast('warn', '消息已入队，但没有 App 连接', '先 adb reverse tcp:8787 tcp:8787，并在 App 中连接实时流');
    }
    var settleMs = Math.min(12000, (Number(payload.delayMs) || 160) * (Number(payload.queued) || 1) + 600);
    setTimeout(pollStatus, settleMs);
  } catch (error) {
    var detail = error.data && Array.isArray(error.data.errors) ? error.data.errors[0] : error.message;
    if (error.data && Array.isArray(error.data.errors)) {
      state.validation = {
        errors: error.data.errors,
        warnings: Array.isArray(error.data.warnings) ? error.data.warnings : [],
        checking: false,
        source: 'server'
      };
      renderValidation();
    }
    toast('error', '推送失败', detail || '服务返回错误');
  } finally {
    state.pushing = false;
    if (ui.push) ui.push.disabled = false;
  }
}

async function pollStatus() {
  if (state.statusBusy) return;
  state.statusBusy = true;
  try {
    var payload = await requestJson('/api/status', { cache: 'no-store' });
    var server = payload.server || {};
    var model = payload.model || {};
    setPill(ui.pillService, 'ok', '在线 · ' + uptimeText(server.uptimeSec));
    if (model.configured) {
      setPill(ui.pillModel, 'ok', 'AI · ' + shortText(model.name || 'model', 22));
      if (ui.pillModel) ui.pillModel.title = (model.baseUrl || '') + ' · ' + (model.name || '');
    } else {
      setPill(ui.pillModel, 'warn', '未配置');
      if (ui.pillModel) ui.pillModel.title = '未检测到可用模型：请检查 config/a2ui.properties 的 llm.baseUrl / llm.model / llm.apiKey';
    }
    var clients = Number(server.clients) || 0;
    setClients(clients);
    setPill(ui.pillClients, clients > 0 ? 'ok' : null, clients + ' 台');
    var last = payload.lastPush;
    var local = state.lastPushLocal;
    var localFresh = local && (Date.now() - local.at < 60000);
    var serverAt = last && last.at ? Number(last.at) * 1000 : 0;
    if (localFresh && (!last || !serverAt || local.at >= serverAt)) {
      setPill(ui.pillPush, 'ok', shortText(local.title || '场景', 16) + ' · ' + local.stamp);
      if (ui.pillPush) ui.pillPush.title = (local.title || '') + ' · ' + (local.count || 0) + ' 条 · ' + (local.clients || 0) + ' 台 App';
    } else if (last && last.at) {
      setPill(ui.pillPush, 'ok', shortText(last.title || '场景', 16) + ' · ' + clockText(last.at));
      if (ui.pillPush) ui.pillPush.title = (last.title || '') + ' · ' + (last.count || 0) + ' 条 · ' + (last.clients || 0) + ' 台 App';
    } else {
      setPill(ui.pillPush, null, '—');
      if (ui.pillPush) ui.pillPush.title = '还没有推送';
    }
    if (server.surfaceId && ui.sseUrl) {
      var base = String(ui.sseUrl.value || '').split('/stream')[0] || 'http://127.0.0.1:8787';
      ui.sseUrl.value = base + '/stream';
    }
    applyAgentStatus(payload.agent);      // 收件箱状态走同一个轮询，不另开定时器
    state.statusWarned = false;
  } catch (error) {
    setPill(ui.pillService, 'bad', '离线');
    setPill(ui.pillModel, 'warn', '—');
    setClients(0);
    setPill(ui.pillClients, 'bad', '0 台');
    if (!state.statusWarned) {
      state.statusWarned = true;
      toast('error', '控制台服务未连接', '在项目目录运行 python -u android-demo/server/a2ui_console_server.py --port 8787');
    }
  } finally {
    state.statusBusy = false;
  }
}

/* ---------------------- 交给 Agent 推理（收件箱：后台只收单，不推理） -------------------- */

function agentStatusLabel(item) {
  var result = isObj(item && item.result) ? item.result : null;
  if (item && item.status === 'done') {
    var name = shortText((result && result.archetypeName) || '车机场景', 24);
    var count = Number(result && result.componentCount);
    if (!isFinite(count)) count = 0;
    return '已生成：' + name + ' · ' + count + ' 件 · ' + ((result && result.provider) || '—');
  }
  if (item && item.status === 'failed') {
    return '失败：' + shortText((result && result.error) || '没给原因', 64);
  }
  return (item && item.status === 'working') ? 'Agent 处理中' : '待捞';
}

function agentItemClass(status) {
  if (status === 'done') return 'done';
  if (status === 'failed') return 'failed';
  if (status === 'working') return 'working';
  return 'pending';
}

function renderAgentInbox() {
  if (ui.agentCount) {
    var text = '待捞 ' + (Number(state.agentPending) || 0);
    if (Number(state.agentWorking) > 0) text += ' · 处理中 ' + state.agentWorking;
    ui.agentCount.textContent = text;
  }
  if (!ui.agentList) return;
  clearNode(ui.agentList);
  var items = Array.isArray(state.agentItems) ? state.agentItems : [];
  if (!items.length) {
    ui.agentList.appendChild(make('div', 'empty-line', '还没有交给 Agent 的场景'));
    return;
  }
  items.forEach(function (item) {
    var row = make('div', 'agent-item ' + agentItemClass(item.status));
    row.appendChild(make('b', null, shortText(item.text || '（空描述）', 54)));
    row.appendChild(make('span', 'st', agentStatusLabel(item)));
    var meta = (item.id || '—') + ' · ' + clockText(item.createdAt);
    if (item.note) meta += ' · ' + shortText(item.note, 40);
    row.appendChild(make('span', 'meta', meta));
    ui.agentList.appendChild(row);
  });
}

function applyAgentStatus(agent) {
  var data = isObj(agent) ? agent : null;
  var items = data && Array.isArray(data.items) ? data.items : [];
  state.agentItems = items.slice(0, 10);
  state.agentPending = Number(data && data.pending) || 0;
  state.agentWorking = Number(data && data.working) || 0;
  if (ui.agentBox) ui.agentBox.hidden = false;
  renderAgentInbox();
}

async function sendToAgent() {
  if (state.agentBusy) return;
  var text = ui.prompt ? ui.prompt.value.trim() : '';
  if (!text) {
    toast('warn', '先把场景描述写进 Prompt', '「交给 Agent」用的就是这个输入框里的文本');
    if (ui.prompt) ui.prompt.focus();
    return;
  }
  state.agentBusy = true;
  if (ui.agentRequest) ui.agentRequest.disabled = true;
  try {
    var record = await requestJson('/api/agent/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    });
    toast('success', '已进收件箱 · 没有生成、没有推送',
      '去 Harness 会话里说一句「看下后台」我就去捞 · ' + ((record && record.id) || ''));
    pollStatus();     // 复用现有轮询函数，立刻刷新状态区
  } catch (error) {
    toast('error', '收件箱收单失败', error.message || '后台没应答');
  } finally {
    state.agentBusy = false;
    if (ui.agentRequest) ui.agentRequest.disabled = false;
  }
}

async function clearAgentInbox() {
  if (state.agentBusy) return;
  state.agentBusy = true;
  if (ui.agentClear) ui.agentClear.disabled = true;
  try {
    var payload = await requestJson('/api/agent/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    var removed = Number(payload && payload.removed) || 0;
    toast('info', removed ? '已清掉 ' + removed + ' 条已处理记录' : '没有已处理的记录',
      removed ? '待捞 / 处理中的仍然保留' : '收件箱里只有待捞和处理中的');
    pollStatus();
  } catch (error) {
    toast('error', '清空已处理失败', error.message || '后台没应答');
  } finally {
    state.agentBusy = false;
    if (ui.agentClear) ui.agentClear.disabled = false;
  }
}

function manualValidate() {
  if (state.parseError) {
    toast('error', 'JSON 解析失败', state.parseError);
    return;
  }
  if (!state.messages.length) {
    toast('warn', '没有可校验的消息');
    return;
  }
  validateServer().then(function () {
    var errors = state.validation && Array.isArray(state.validation.errors) ? state.validation.errors : [];
    var warnings = state.validation && Array.isArray(state.validation.warnings) ? state.validation.warnings : [];
    if (errors.length) toast('error', '校验发现 ' + errors.length + ' 个错误', errors[0]);
    else if (warnings.length) toast('warn', '校验通过，但有 ' + warnings.length + ' 条提示', warnings[0]);
    else toast('success', '校验通过', state.messages.length + ' 条 A2UI 消息');
  });
}

function insertTab() {
  var start = ui.editor.selectionStart;
  var end = ui.editor.selectionEnd;
  var text = ui.editor.value;
  var spaces = '  ';
  var next = text.slice(0, start) + spaces + text.slice(end);
  ui.editor.value = next;
  ui.editor.selectionStart = ui.editor.selectionEnd = start + spaces.length;
  updateGutter();
  ui.editor.dispatchEvent(new Event('input'));
}

function openHelp(open) {
  if (!ui.helpModal) return;
  ui.helpModal.classList.toggle('open', Boolean(open));
  ui.helpModal.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (open && ui.helpModal.querySelector('.modal-close')) {
    setTimeout(function () { ui.helpModal.querySelector('.modal-close').focus(); }, 60);
  }
}

function bindEvents() {
  if (ui.prompt) {
    ui.prompt.addEventListener('input', updatePromptCount);
    ui.prompt.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        generateScene();
      }
    });
  }

  function onChipClick(event) {
    var chip = event.target.closest('.chip');
    if (!chip) return;
    var text = chip.getAttribute('data-prompt') || chip.textContent || '';
    if (ui.prompt) {
      ui.prompt.value = text;
      updatePromptCount();
    }
    if (event.shiftKey) {
      toast('info', '示例已填入', '按 Ctrl+Enter 或点击生成');
      if (ui.prompt) ui.prompt.focus();
      return;
    }
    generateScene();
  }
  if (ui.chipsHmi) ui.chipsHmi.addEventListener('click', onChipClick);

  if (ui.hmiUseModel) ui.hmiUseModel.addEventListener('change', function () {
    state.useModel = !!ui.hmiUseModel.checked;
    if (ui.hmiIntent) ui.hmiIntent.disabled = state.useModel;
    if (ui.generateLabel && !state.generating) ui.generateLabel.textContent = genLabelText();
    toast('info', state.useModel ? '已开启「模型写块」' : '已关闭「模型写块」',
      state.useModel ? '车机块改由本地模型写、服务端 compileHmiBlocks 纠偏（可能要几十秒）；参考库优先自动让位'
                     : '车机场景回到意图层（纯自然语言 → SceneSpec）或旧的服务端直接组装');
  });

  if (ui.hmiIntent) ui.hmiIntent.addEventListener('change', function () {
    state.intentMode = !!ui.hmiIntent.checked;
    if (ui.generateLabel && !state.generating) ui.generateLabel.textContent = genLabelText();
    toast('info', state.intentMode ? '已开启参考库优先' : '已关闭（回到服务端直接组装）',
      state.intentMode ? '自然语言先解析成 SceneSpec，再确定性编译；画面上会显示置信度和证据链'
                       : '回到旧的 hmi-composer 直接组装（不再解析意图）');
  });

  if (ui.generate) ui.generate.addEventListener('click', generateScene);
  if (ui.agentRequest) ui.agentRequest.addEventListener('click', sendToAgent);
  if (ui.agentClear) ui.agentClear.addEventListener('click', clearAgentInbox);
  if (ui.push) ui.push.addEventListener('click', pushToApp);
  if (ui.copySse) ui.copySse.addEventListener('click', function () {
    copyText(ui.sseUrl ? ui.sseUrl.value : '', 'SSE 地址已复制');
  });
  if (ui.copySseTop) ui.copySseTop.addEventListener('click', function () {
    copyText(ui.sseUrl ? ui.sseUrl.value : '', 'SSE 地址已复制');
  });
  if (ui.copyJson) ui.copyJson.addEventListener('click', copyJson);
  if (ui.downloadJson) ui.downloadJson.addEventListener('click', downloadJson);
  if (ui.clearHistory) ui.clearHistory.addEventListener('click', function () {
    state.history = [];
    renderHistory();
    toast('info', '本次会话记录已清空');
  });

  if (ui.editor) {
    ui.editor.addEventListener('input', function () {
      updateGutter();
      if (state.parseTimer) clearTimeout(state.parseTimer);
      state.parseTimer = setTimeout(function () {
        state.parseTimer = null;
        parseEditor(false);
      }, 350);
    });
    ui.editor.addEventListener('scroll', function () {
      if (ui.gutter) ui.gutter.scrollTop = ui.editor.scrollTop;
    });
    ui.editor.addEventListener('keydown', function (event) {
      if (event.key === 'Tab') {
        event.preventDefault();
        insertTab();
      }
    });
  }

  document.querySelectorAll('[data-editor]').forEach(function (button) {
    button.addEventListener('click', function () {
      var action = button.getAttribute('data-editor');
      if (action === 'format') formatEditor();
      else if (action === 'minify') minifyEditor();
      else if (action === 'validate') manualValidate();
      else if (action === 'clear') clearEditor();
    });
  });

  if (ui.valToggle) ui.valToggle.addEventListener('click', function () {
    state.valExpanded = !state.valExpanded;
    renderValidation();
  });

  if (ui.openHelp) ui.openHelp.addEventListener('click', function () { openHelp(true); });
  var closeButtons = document.querySelectorAll('[data-close="help"]');
  closeButtons.forEach(function (button) {
    button.addEventListener('click', function () { openHelp(false); });
  });

  document.querySelectorAll('[data-copy]').forEach(function (button) {
    button.addEventListener('click', function () {
      copyText(button.getAttribute('data-copy') || '', '命令已复制');
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && ui.helpModal && ui.helpModal.classList.contains('open')) {
      openHelp(false);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      if (ui.helpModal && ui.helpModal.classList.contains('open')) return;
      if (event.target && event.target.tagName === 'TEXTAREA' && event.target !== ui.prompt) return;
      event.preventDefault();
      generateScene();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) pollStatus();
  });
}

function init() {
  bindEvents();
  updatePromptCount();
  updatePhoneTime();
  if (ui.hmiIntent) state.intentMode = !!ui.hmiIntent.checked;
  applyCarUiMode(true);
  setClients(0);
  loadDemo(true);
  if (ui.sseUrl && (!ui.sseUrl.value || ui.sseUrl.value.indexOf('/stream') < 0)) {
    var origin = location.protocol === 'file:' ? 'http://127.0.0.1:8787' : location.origin;
    ui.sseUrl.value = origin + '/stream';
  }
  renderHistory();
  renderAgentInbox();      // 先画空收件箱，pollStatus 回来再填
  pollStatus();
  setInterval(updatePhoneTime, 30000);
  setInterval(pollStatus, 3000);
}

init();
})();
