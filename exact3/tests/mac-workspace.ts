import { createConnection } from 'node:net';
import { resolve } from 'node:path';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
import { fixtureService } from '../../tools/agent-fixture';

export function workspaceFixture() {
  const mounted = Promise.withResolvers<void>();
  const service = fixtureService([{
    id: 'fixture', name: 'Fixture',
    async status() {
      return { ready: true, problem: '', command: '', models: [{ id: 'test', label: 'Test model' }] };
    },
    async open({ emit }) {
      return {
        async send() {
          emit({ type: 'text', delta: '**Items**' });
          await mounted.promise;
          emit({ type: 'text', delta: '\n\n' + '- **Item**\n'.repeat(100) + '\nEnd of transcript' });
          emit({ type: 'done' });
        },
        interrupt() {}, stop() {},
      };
    },
  }]);
  async function checkReply(dir: string, project: string) {
    await service.chat(project).send('List the items', '', 'fixture/test', '');
    const report = resolve(dir, 'reply-position');
    for (let i = 0; i < 100 && !await Bun.file(report).exists(); i++) await Bun.sleep(100);
    if (!await Bun.file(report).exists()) throw Error('Reply did not mount in a scroll view');
    mounted.resolve();
    for (let i = 0; i < 100; i++) {
      const position = await readFile(report, 'utf8');
      if (position.startsWith('bottom')) return console.log('PASS mounted transcript', position);
      if (position !== 'mounted') throw Error('Transcript did not follow: ' + position);
      await Bun.sleep(100);
    }
    throw Error('Timed out waiting for the extended reply');
  }
  return { service, stageTranscriptProbe, run: (executable: string, dir: string, project: string) =>
    testWorkspace(executable, dir, project, () => checkReply(dir, project)) };
}

// Observe the mounted reply without changing the drawer, marker or scroll view.
async function stageTranscriptProbe(cwd: string) {
  const path = resolve(cwd, 'modules/reply-text/macos/ReplyText.swift');
  const source = await readFile(path, 'utf8');
  const probe = await readFile(resolve(import.meta.dir, 'mounted-reply.swift'), 'utf8');
  const display = 'label.display(props.runs, fallback: props.source)';
  if (!source.includes(display)) throw Error('Cannot attach the native reply observer');
  await Bun.write(path, source.replace(display, '$&\n    observeReply(label)') + '\n' + probe);
}

// The development host takes one JSON command per connection.
function command(path: string, op: string, testId?: string, text?: string) {
  return new Promise<{ ok: boolean; url: string; texts: string[]; error?: string }>((accept, reject) => {
    const client = createConnection(path);
    let reply = '';
    client.setEncoding('utf8');
    client.setTimeout(5000, () => client.destroy(Error('Studio stopped responding')));
    client.on('error', reject);
    client.on('connect', () => client.write(JSON.stringify({ op, testId, text }) + '\n'));
    client.on('data', part => { reply += part; });
    client.on('end', () => {
      try { accept(JSON.parse(reply)); } catch (error) { reject(error); }
    });
  });
}

async function testWorkspace(executable: string, dir: string, project: string, checkReply: () => Promise<void>) {
  const script = resolve(dir, 'transcript-end.swift');
  await Bun.write(script, [
    await readFile(resolve(import.meta.dir, '../reply-text/macos/TranscriptEnd.swift'), 'utf8'),
    await readFile(resolve(import.meta.dir, 'transcript-end.swift'), 'utf8'),
  ].join('\n'));
  const probe = Bun.spawn(['xcrun', 'swift', '-swift-version', '6', script], { stdout: 'inherit', stderr: 'inherit' });
  if (await probe.exited) throw Error('Native transcript scrolling failed');

  const name = 'Saved Mac screen';
  let zoom = '';
  for (const pass of ['edit', 'reopen', 'recover']) {
    // Keep the path short enough for a Darwin Unix socket.
    const control = await mkdtemp('/tmp/studio-control-');
    const socket = resolve(control, 'control');
    const capture = pass === 'reopen' ? ['--exact-probe', resolve(dir, 'reopened.json'),
      '--exact-snapshot-png', resolve(dir, 'reopened.png'), '--exact-probe-wait-ms', '3500',
      '--exact-script', 'press:layout-options;wait:200'] : [];
    const app = Bun.spawn([executable, '--exact-background', '--exact-appearance', 'light', ...capture, '--exact-control-socket', socket,
      '-ApplePersistenceIgnoreState', 'YES'], { env: { ...process.env, HOME: dir, CFFIXED_USER_HOME: dir }, stdout: 'inherit', stderr: 'inherit' });
    try {
      async function waitFor(test: (texts: string[], url: string) => boolean) {
        const end = Date.now() + 30000;
        while (true) {
          if (app.exitCode !== null) throw Error('Studio exited early');
          const state = await command(socket, 'show').catch(error => {
            if (error.code !== 'ENOENT' && error.code !== 'ECONNREFUSED') throw error;
          });
          if (state?.ok && test(state.texts, state.url)) return state.texts;
          if (Date.now() > end) throw Error('Workspace never settled: ' + JSON.stringify(state));
          await Bun.sleep(150);
        }
      }
      const act = async (op: string, id: string, text?: string) => {
        const result = await command(socket, op, id, text);
        if (!result.ok) throw Error(id + ': ' + JSON.stringify(result));
      };
      // AppKit can constrain the initial window to the available desktop.
      // Wait for the second screen to change the fit from this window's starting zoom.
      const zoomLabel = (texts: string[]) => texts.find(text => /^\d+%$/.test(text));
      let initialZoom: string | undefined;
      if (pass === 'edit') {
        const initial = await waitFor(texts => texts.includes('Home') && !!zoomLabel(texts));
        initialZoom = zoomLabel(initial);
        await act('press', 'preview');
        await act('press', 'close-preview');
        await act('press', 'new-screen');
        await act('type', 'new-screen-name', name);
        await act('press', 'create-screen');
      }
      if (pass === 'recover') {
        await waitFor(texts => texts.includes('Home') && !texts.includes(name));
        await act('press', 'project-connection');
        await waitFor(texts => texts.includes('Removed projects'));
        await act('press', 'removed-project-0');
      }
      const scene = await waitFor((texts, url) => !url.startsWith('/add-screen') && texts.includes(name) && !!zoomLabel(texts) && zoomLabel(texts) !== initialZoom);
      if (pass === 'edit') {
        const fit = zoomLabel(scene);
        if (!fit) throw Error('No zoom label');
        // The reopened workspace needs room for both marks (44px in an
        // 80-unit gap). A small window can initially fit the screens at 40%.
        let percent = parseInt(fit, 10);
        do {
          percent += 10;
          zoom = percent + '%';
          await act('press', 'zoom-in');
          await waitFor(texts => texts.includes(zoom));
        } while (percent < 60);
        const root = resolve(dir, 'data');
        const { projects } = await Bun.file(resolve(root, 'projects.json')).json();
        const file = Bun.file(resolve(root, 'projects', projects[0].key, 'workspace.json'));
        const deadline = Date.now() + 10000;
        while (true) {
          const saved = await file.json();
          if (saved.workspace.screens.some((screen: { name: string }) => screen.name === name)
              && Math.round(saved.camera?.zoom * 100) + '%' === zoom) break;
          if (Date.now() > deadline) throw Error('Screen or zoom failed to persist');
          await Bun.sleep(100);
        }
      } else if (pass === 'reopen') {
        await waitFor(texts => texts.includes(name) && texts.includes(zoom));
        // The control socket includes hidden labels. The rendered probe excludes
        // zero-size content, so it catches popovers opening as empty cards.
        const report = resolve(dir, 'reopened.json');
        for (let i = 0; i < 80 && !await Bun.file(report).exists(); i++) await Bun.sleep(100);
        const { dialogs_open, texts } = JSON.parse(await readFile(report, 'utf8'));
        if (dialogs_open !== 1 || !texts.includes('Single column') || !texts.includes('Collage'))
          throw Error('Layout menu opened without its choices');

        // One copy of each label always remains in the sidebar.
        await act('press', 'layout-options');
        await act('press', 'view-view-1');
        const marks = (badgeCopies: number, titleCopies: number) => (labels: string[]) =>
          labels.filter(t => t === '720 × 520').length === badgeCopies &&
          labels.filter(t => t === name).length === titleCopies;
        await waitFor(marks(2, 2));

        // At 35–44% the 80-unit gap fits the 20px title or the 24px
        // badge alone. The title takes priority when both cannot fit.
        const start = parseInt(zoom, 10);
        const middle = Math.ceil((start - 44) / 10);
        const steps = Math.ceil((start - 20) / 10);
        for (let i = 0; i < middle; i++) await act('press', 'zoom-out');
        await waitFor(marks(1, 2));
        for (let i = middle; i < steps; i++) await act('press', 'zoom-out');
        await waitFor(marks(1, 1));
        for (let i = 0; i < steps; i++) await act('press', 'zoom-in');
        await waitFor(marks(2, 2));
        await act('press', 'project-connection');
        await act('press', 'menu-project-settings');
        await act('press', 'remove-project');
        await waitFor(texts => texts.includes('Remove from list'));
        await act('press', 'confirm-remove-project');
        await waitFor(texts => texts.includes('Home') && !texts.includes(name));
      } else {
        await waitFor(texts => texts.includes(name) && texts.includes(zoom));
        await act('press', 'project-connection');
        await act('press', 'menu-new-project');
        await act('type', 'project-name', 'Transcript');
        await act('type', 'project-url', project);
        await act('press', 'save-project');
        await waitFor(texts => texts.includes('Connect only'));
        await act('press', 'onboarding-connect-only');
        const connected = await waitFor(texts => texts.includes('Transcript') && !texts.includes('Connect only'));
        if (!connected.includes('What should change?')) await act('press', 'toggle-chat');
        await waitFor(texts => texts.includes('Test model'));
        await checkReply();
        await act('press', 'chat-close');
      }
      console.log('PASS native workspace', pass, zoom);
      await command(socket, 'close');
      await Promise.race([app.exited, Bun.sleep(2000)]);
    } finally {
      if (app.exitCode === null) app.kill();
      await app.exited;
      await rmdir(control).catch(() => {});
    }
  }
}
