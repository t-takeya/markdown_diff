'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function loadExtension({ enabled = true, failRead = false, extension = 'md', originalExtension = extension,
  originalScheme = 'git', modifiedScheme = 'file', dirty = false, config = {}, gitRoot = 'C:/repo',
  failRevParse = false, failShow = false, headText = '# HEAD', workingText = '# Working tree', modifiedText = '# After\n\n![image](image.png)' } = {}) {
  class Uri {
    constructor(scheme, fsPath) { this.scheme = scheme; this.fsPath = fsPath; }
    toString() { return `${this.scheme}:${this.fsPath}`; }
    static file(filePath) { return new Uri('file', filePath); }
    static parse(value) { const index = value.indexOf(':'); return new Uri(value.slice(0, index), value.slice(index + 1)); }
    static joinPath(uri, relative) { return Uri.file(path.join(uri.fsPath, relative)); }
  }
  class TabInputTextDiff {
    constructor(original, modified) { this.original = original; this.modified = modified; }
  }
  const original = new Uri(originalScheme, `C:/repo/example.${originalExtension}`);
  const modified = new Uri(modifiedScheme, `C:/repo/example.${extension}`);
  const tab = { input: new TabInputTextDiff(original, modified), isActive: true, isDirty: dirty };
  const group = { activeTab: tab, tabs: [tab], viewColumn: 2 };
  const settings = { renderSourceControlDiff: enabled, ...config };
  const behavior = { failRead };
  const panels = [];
  const reads = [];
  const fileReads = [];
  const closed = [];
  const warnings = [];
  const infos = [];
  const executed = [];
  const webviewUris = [];
  const providers = new Map();
  const commands = new Map();
  const gitCalls = [];
  let onTabs;
  const vscode = {
    Uri, TabInputTextDiff,
    ViewColumn: { Beside: -2, Active: -1 },
    EventEmitter: class { constructor() { this.event = () => {}; } fire() {} dispose() {} },
    workspace: {
      textDocuments: [],
      fs: { readFile: async (uri) => { fileReads.push(uri); return Buffer.from(workingText); } },
      getWorkspaceFolder: () => undefined,
      registerTextDocumentContentProvider: (scheme, provider) => { providers.set(scheme, provider); return { dispose() {} }; },
      getConfiguration: () => ({ get: (key, fallback) => (key in settings ? settings[key] : fallback) }),
      openTextDocument: async (uri) => {
        reads.push(uri);
        if (behavior.failRead) { throw new Error('Git revision unavailable'); }
        return { getText: () => uri === original ? '# Before\n\n[link][ref]\n\n[ref]: https://example.com' : modifiedText };
      }
    },
    commands: {
      registerCommand: (name, handler) => { commands.set(name, handler); return { dispose() {} }; },
      executeCommand: async (...args) => { executed.push(args); }
    },
    window: {
      tabGroups: {
        all: [group],
        onDidChangeTabs: (listener) => { onTabs = listener; return { dispose() {} }; },
        close: async (item) => { closed.push(item); return true; }
      },
      showWarningMessage: (message) => warnings.push(message),
      showInformationMessage: (message) => infos.push(message),
      createWebviewPanel: (type, title, column, options) => {
        const panel = { type, title, column, options, webview: {
          cspSource: 'https://webview.example',
          asWebviewUri: (uri) => {
            webviewUris.push(uri);
            return { toString: () => `https://webview.example/${path.basename(uri.fsPath)}` };
          }
        } };
        panels.push(panel);
        return panel;
      }
    }
  };
  const sandbox = {
    require: (name) => {
      if (name === 'vscode') { return vscode; }
      if (name === 'child_process') {
        return { execFile(command, args, options, callback) {
          gitCalls.push(args);
          if (args.includes('rev-parse')) {
            callback(failRevParse ? new Error('not a git repository') : null, gitRoot);
          } else {
            callback(failShow ? new Error('path does not exist in HEAD') : null, headText);
          }
        } };
      }
      return require(name);
    },
    module: { exports: {} }, Buffer
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'extension.js'), 'utf8'), sandbox);
  return { api: sandbox.module.exports, vscode, commands, gitCalls, tab, original, modified, panels, reads, closed, warnings,
    settings, behavior, fileReads, infos, executed, webviewUris, providers,
    activate() { sandbox.module.exports.activate({ subscriptions: [] }); },
    notify() { onTabs({ opened: [tab], changed: [tab], closed: [] }); }
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('automatically renders the exact Git diff revisions in the original editor group', async () => {
  const state = loadExtension();
  state.activate();
  state.notify();
  await settle();
  assert.deepEqual(state.reads, [state.original, state.modified]);
  assert.equal(state.panels.length, 1);
  assert.equal(state.panels[0].column, 2);
  assert.deepEqual(state.closed, [state.tab]);
  const html = state.panels[0].webview.html;
  assert.match(html, /<h1>Before<\/h1>/);
  assert.match(html, /<h1>After<\/h1>/);
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /src="https:\/\/webview.example\/image.png"/);
  assert.match(html, /Content-Security-Policy/);
  assert.equal(state.panels[0].options.enableScripts, true);
  assert.match(html, /script-src 'nonce-[^']+'/);
  assert.match(html, /<div id="change-ruler"/);
  assert.match(html, /<section class="row" data-change="changed">/);
});

test('raw HTML in Markdown stays escaped now that webview scripts are enabled', async () => {
  const state = loadExtension({ modifiedText: '<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>' });
  state.activate();
  state.notify();
  await settle();
  const html = state.panels[0].webview.html;
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;img src=x onerror=alert\(2\)&gt;/);
  assert.doesNotMatch(html, /<img src=x onerror/);
});

test('staged changes read both Git URIs rather than the working tree', async () => {
  const state = loadExtension({ modifiedScheme: 'git', extension: 'markdown' });
  state.activate();
  await settle();
  assert.deepEqual(state.reads, [state.original, state.modified]);
  assert.equal(state.panels.length, 1);
});

test('opening a Markdown diff after activation triggers a rendered preview', async () => {
  const state = loadExtension({ extension: 'mdown' });
  state.tab.isActive = false;
  state.activate();
  assert.equal(state.reads.length, 0);
  state.tab.isActive = true;
  state.notify();
  await settle();
  assert.equal(state.panels.length, 1);
  assert.deepEqual(state.closed, [state.tab]);
});

test('setting disabled, non-Markdown, non-Git, and dirty tabs retain the standard diff', async () => {
  for (const options of [{ enabled: false }, { extension: 'txt' }, { extension: 'png' },
    { originalExtension: 'txt' }, { dirty: true }, { originalScheme: 'file' }, { modifiedScheme: 'untitled' }]) {
    const state = loadExtension(options);
    state.activate();
    await settle();
    assert.equal(state.reads.length, 0);
    assert.equal(state.panels.length, 0);
    assert.equal(state.closed.length, 0);
    assert.equal(state.warnings.length, 0);
  }
});

test('explicit unsupported selections never fall back to the active Markdown editor', async () => {
  const state = loadExtension({ enabled: false });
  state.vscode.window.activeTextEditor = { document: { languageId: 'markdown', uri: state.modified } };
  state.activate();
  const txt = state.vscode.Uri.file('C:/repo/notes.txt');
  const png = state.vscode.Uri.file('C:/repo/image.png');
  const unsupported = [txt, { resourceUri: png }, { uri: txt }, [txt],
    [state.modified, txt], {}, null, new state.vscode.Uri('untitled', 'example.md')];
  for (const handler of state.commands.values()) {
    for (const selection of unsupported) {
      await handler(selection);
    }
  }
  assert.equal(state.gitCalls.length, 0);
  assert.equal(state.reads.length, 0);
  assert.equal(state.panels.length, 0);
  assert.equal(state.closed.length, 0);
  assert.equal(state.warnings.length, 0);
});

test('a non-Markdown filename in Markdown language mode does not start a Git diff', async () => {
  const state = loadExtension({ enabled: false, extension: 'txt' });
  state.vscode.window.activeTextEditor = { document: { languageId: 'markdown', uri: state.modified } };
  state.activate();
  for (const handler of state.commands.values()) { await handler(); }
  assert.equal(state.gitCalls.length, 0);
  assert.equal(state.panels.length, 0);
});

test('explicit Markdown preview commands still accept URIs and resource wrappers', async () => {
  for (const extension of ['md', 'markdown', 'mdown', 'MD']) {
    const state = loadExtension({ enabled: false, extension });
    state.activate();
    for (const selection of [state.modified, { resourceUri: state.modified },
      { uri: state.modified }, [{ resourceUri: state.modified }]]) {
      await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(selection);
    }
    assert.equal(state.panels.length, 4);
    assert.equal(state.gitCalls.length, 8);
    assert.equal(state.warnings.length, 0);
  }
});

test('an unreadable revision keeps the source diff open', async () => {
  const state = loadExtension({ failRead: true });
  state.activate();
  await settle();
  assert.equal(state.panels.length, 0);
  assert.equal(state.closed.length, 0);
  assert.match(state.warnings[0], /Git revision unavailable/);
});

test('a diff closed while loading does not reopen a preview', async () => {
  const state = loadExtension();
  state.activate();
  state.tab.isActive = false;
  await settle();
  assert.equal(state.panels.length, 0);
  assert.equal(state.closed.length, 0);
  state.tab.isActive = true;
  state.notify();
  await settle();
  assert.equal(state.panels.length, 1);
});

test('fenced code with blank lines and nested list paragraphs stay intact', () => {
  const { api } = loadExtension();
  const code = '```js\nconst x = 1;\n\nconsole.log(x);\n```';
  const rows = api.buildPreviewRows(code, code);
  assert.equal(rows.length, 1);
  assert.match(rows[0].left, /const x = 1;\n\nconsole.log\(x\);/);
  const list = '- First\n\n  Paragraph inside first item\n\n- Second';
  const listRows = api.buildPreviewRows(list, list);
  assert.equal(listRows.length, 1);
  assert.match(listRows[0].left, /<ul>/);
  assert.match(listRows[0].left, /Paragraph inside first item/);
  const table = '| Name | Value |\n| --- | --- |\n| Item | **Bold** |';
  const tableRows = api.buildPreviewRows(table, table);
  assert.equal(tableRows.length, 1);
  assert.match(tableRows[0].left, /<table>/);
  assert.match(tableRows[0].left, /<strong>Bold<\/strong>/);
});

test('rendered equality compares output HTML, so equivalent syntax matches but code whitespace does not', () => {
  const { api } = loadExtension();
  assert.equal(api.buildPreviewRows('**bold**', '__bold__')[0].leftKind, 'unchanged');
  assert.equal(api.buildPreviewRows('# Title', 'Title\n=====')[0].leftKind, 'unchanged');
  assert.equal(api.buildPreviewRows('```\na  b\n```', '```\na b\n```')[0].leftKind, 'changed');
  assert.equal(api.buildPreviewRows('a  \nb', 'a\nb')[0].leftKind, 'changed');
});

test('added, removed, and changed blocks receive the correct highlights', () => {
  const { api } = loadExtension();
  assert.equal(api.buildPreviewRows('', '# Added')[0].rightKind, 'added');
  assert.equal(api.buildPreviewRows('# Removed', '')[0].leftKind, 'removed');
  const rows = api.buildPreviewRows('# Same\n\nOld\n\nEnd', '# Same\n\nNew\n\nEnd');
  assert.deepEqual(Array.from(rows, (row) => row.leftKind), ['unchanged', 'changed', 'unchanged']);
  assert.match(api.buildPreviewRows('<script>alert(1)</script>', '')[0].left, /&lt;script&gt;/);
});

test('changed rows are marked by kind for the scrollbar ruler and unchanged files have no ruler', () => {
  const { api } = loadExtension();
  const html = api.buildPreviewDiffHtml('t', '# A\n\nOld\n\nGone', '# A\n\nNew\n\nAdded', {});
  assert.equal((html.match(/data-change="changed"/g) || []).length, 2);
  const removed = api.buildPreviewDiffHtml('t', '# A\n\nGone', '# A', {});
  assert.match(removed, /data-change="removed"/);
  const same = api.buildPreviewDiffHtml('t', '# A', '# A', {});
  assert.doesNotMatch(same, /data-change|id="change-ruler"|<script/);
});

function runRulerScript(html, { scrollHeight, clientHeight = 600, innerWidth = 1000, clientWidth = 1000 }) {
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
  let padding = '';
  const body = { style: {} };
  Object.defineProperty(body.style, 'paddingRight', {
    get: () => padding,
    set: (value) => { padding = value; }
  });
  const root = { clientHeight, clientWidth, get scrollHeight() { return scrollHeight(padding); } };
  const ruler = { style: {}, textContent: '', appendChild() {} };
  const rows = [{ getAttribute: () => 'changed', getBoundingClientRect: () => ({ top: 10, height: 20 }) }];
  const observers = [];
  class ResizeObserver { constructor(callback) { observers.push(callback); } observe() {} }
  const window = { innerWidth, scrollY: 0, addEventListener() {}, ResizeObserver };
  const document = { documentElement: root, body, getElementById: () => ruler, querySelectorAll: () => rows,
    createElement: () => ({ style: {} }) };
  vm.runInNewContext(script, { window, document, ResizeObserver });
  // The body observer reports once per frame when the body's size ended up different from the last report.
  let reported = '';
  let frames = 0;
  while (padding !== reported && frames < 10) {
    reported = padding;
    observers.forEach((callback) => callback());
    frames++;
  }
  return { padding, rulerShown: ruler.style.display !== 'none', settled: padding === reported };
}

test('the scrollbar ruler settles on one padding when the padding itself changes whether the page scrolls', () => {
  const { api } = loadExtension();
  const html = api.buildPreviewDiffHtml('t', '# A\n\nOld', '# A\n\nNew', {});
  // Overlay scrollbar; the page overflows without the padding and fits with it, as a shrinking image can.
  const boundary = runRulerScript(html, { scrollHeight: (padding) => (padding ? 590 : 610) });
  assert.equal(boundary.settled, true);
  assert.equal(boundary.padding, '8px');
  assert.equal(boundary.rulerShown, false);
  const tall = runRulerScript(html, { scrollHeight: () => 900 });
  assert.deepEqual(tall, { padding: '8px', rulerShown: true, settled: true });
  const short = runRulerScript(html, { scrollHeight: () => 400 });
  assert.deepEqual(short, { padding: '', rulerShown: false, settled: true });
  const classic = runRulerScript(html, { scrollHeight: () => 900, clientWidth: 985 });
  assert.deepEqual(classic, { padding: '', rulerShown: true, settled: true });
});

test('explicit source diff commands open vscode.diff with Git HEAD and working tree documents', async () => {
  for (const name of ['markdownFormatDiff.showFormattedDiff', 'markdownFormatDiff.showFormattedDiffFromSourceControl']) {
    const state = loadExtension({ enabled: false });
    state.activate();
    await state.commands.get(name)(state.modified);
    assert.equal(state.executed.length, 1);
    const [command, baseUri, workingUri, title, options] = state.executed[0];
    assert.equal(command, 'vscode.diff');
    assert.equal(title, 'example.md: Git Base vs Working Tree');
    assert.deepEqual({ ...options }, { preview: false, viewColumn: state.vscode.ViewColumn.Beside });
    const provider = state.providers.get('markdown-format-diff');
    assert.equal(provider.provideTextDocumentContent(baseUri), '# HEAD');
    assert.equal(provider.provideTextDocumentContent(workingUri), '# Working tree');
    assert.notEqual(baseUri.toString(), workingUri.toString());
    assert.equal(state.warnings.length, 0);

    state.api.deactivate();
    assert.equal(provider.provideTextDocumentContent(baseUri), '');
  }
});

test('openBeside=false opens explicit diffs in the active column', async () => {
  const state = loadExtension({ enabled: false, config: { openBeside: false } });
  state.activate();
  await state.commands.get('markdownFormatDiff.showFormattedDiff')(state.modified);
  await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(state.modified);
  assert.equal(state.executed[0][4].viewColumn, state.vscode.ViewColumn.Active);
  assert.equal(state.panels[0].column, state.vscode.ViewColumn.Active);

  const beside = loadExtension({ enabled: false });
  beside.activate();
  await beside.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(beside.modified);
  assert.equal(beside.panels[0].column, beside.vscode.ViewColumn.Beside);
});

test('explicit commands report when Git has no Markdown changes', async () => {
  const state = loadExtension({ enabled: false, headText: '# Same', workingText: '# Same' });
  state.activate();
  for (const handler of state.commands.values()) { await handler(state.modified); }
  assert.deepEqual(state.infos, Array(4).fill('Git has no Markdown changes for this file.'));
  assert.equal(state.executed.length, 0);
  assert.equal(state.panels.length, 0);
});

test('files outside a Git repository warn without reading HEAD', async () => {
  for (const options of [{ failRevParse: true }, { gitRoot: 'C:/other' }]) {
    const state = loadExtension({ enabled: false, ...options });
    state.activate();
    for (const handler of state.commands.values()) { await handler(state.modified); }
    assert.deepEqual(state.warnings, Array(4).fill('This file is not inside a Git repository.'));
    assert.ok(state.gitCalls.every((args) => args.includes('rev-parse')));
    assert.equal(state.executed.length, 0);
    assert.equal(state.panels.length, 0);
  }
});

test('a file missing from HEAD is shown as entirely added', async () => {
  const state = loadExtension({ enabled: false, failShow: true });
  state.activate();
  await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(state.modified);
  assert.equal(state.panels.length, 1);
  const html = state.panels[0].webview.html;
  assert.match(html, /No matching preview block/);
  assert.match(html, /<div class="block added"><h1>Working tree<\/h1>/);
  assert.equal(state.warnings.length, 0);
});

test('Git is queried with the repository root and a slash-separated HEAD path', async () => {
  const state = loadExtension({ enabled: false });
  state.activate();
  await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(state.vscode.Uri.file('C:/repo/docs/guide.md'));
  assert.deepEqual(Array.from(state.gitCalls, (args) => [...args]), [
    ['-C', 'C:/repo/docs', 'rev-parse', '--show-toplevel'],
    ['-C', 'C:/repo', 'show', 'HEAD:docs/guide.md']
  ]);

  const inFolder = loadExtension({ enabled: false });
  inFolder.vscode.workspace.getWorkspaceFolder = () => ({ uri: inFolder.vscode.Uri.file('C:/repo') });
  inFolder.activate();
  await inFolder.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(inFolder.vscode.Uri.file('C:/repo/docs/guide.md'));
  assert.deepEqual([...inFolder.gitCalls[0]], ['-C', 'C:/repo', 'rev-parse', '--show-toplevel']);
});

test('unsaved editor content is preferred over the file on disk', async () => {
  const state = loadExtension({ enabled: false });
  state.vscode.workspace.textDocuments = [{ uri: state.vscode.Uri.file(state.modified.fsPath), getText: () => '# Unsaved edit' }];
  state.activate();
  await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(state.modified);
  assert.equal(state.fileReads.length, 0);
  assert.match(state.panels[0].webview.html, /<h1>Unsaved edit<\/h1>/);
  assert.doesNotMatch(state.panels[0].webview.html, /Working tree/);
});

test('only relative image sources are rewritten to webview URIs', async () => {
  const workingText = ['![a](local.png)', '![b](a&b.png)', '![c](https://cdn.example/x.png)',
    '![d](data:image/png;base64,AAAA)', '![e](//host.example/y.png)', '![f](#anchor)'].join('\n\n');
  const state = loadExtension({ enabled: false, workingText });
  state.activate();
  await state.commands.get('markdownFormatDiff.showFormattedPreviewDiff')(state.modified);
  assert.deepEqual(state.webviewUris.map((uri) => path.basename(uri.fsPath)), ['local.png', 'a&b.png']);
  const html = state.panels[0].webview.html;
  assert.match(html, /src="https:\/\/webview.example\/local.png"/);
  assert.match(html, /src="https:\/\/cdn.example\/x.png"/);
  assert.match(html, /src="data:image\/png;base64,AAAA"/);
  assert.match(html, /src="\/\/host.example\/y.png"/);
  assert.match(html, /src="#anchor"/);
});

test('disabling the setting while revisions load keeps the standard diff', async () => {
  const state = loadExtension();
  state.activate();
  state.settings.renderSourceControlDiff = false;
  await settle();
  assert.equal(state.panels.length, 0);
  assert.equal(state.closed.length, 0);
  state.settings.renderSourceControlDiff = true;
  state.notify();
  await settle();
  assert.equal(state.panels.length, 1);
});

test('a failed render retries when the diff is activated again, not on every tab event', async () => {
  const state = loadExtension({ failRead: true });
  state.activate();
  await settle();
  state.notify();
  await settle();
  assert.equal(state.warnings.length, 1);
  assert.equal(state.reads.length, 2);

  state.behavior.failRead = false;
  state.tab.isActive = false;
  state.notify();
  state.tab.isActive = true;
  state.notify();
  await settle();
  assert.equal(state.panels.length, 1);
  assert.deepEqual(state.closed, [state.tab]);
  assert.equal(state.warnings.length, 1);
});

test('a failure closing the text diff after rendering does not render a second preview', async () => {
  const state = loadExtension();
  state.vscode.window.tabGroups.close = async () => { throw new Error('close failed'); };
  state.activate();
  await settle();
  assert.equal(state.panels.length, 1);
  assert.match(state.warnings[0], /close failed/);
  state.tab.isActive = false;
  state.notify();
  state.tab.isActive = true;
  state.notify();
  await settle();
  assert.equal(state.panels.length, 1);
});
