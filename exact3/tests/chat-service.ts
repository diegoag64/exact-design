import { AgentService, openApp } from '../../tools/agent-chat';
import type { AgentProvider } from '../../tools/agent-provider';

// Only the model is scripted. The compiler, filesystem, preview and history
// must follow the same path as a signed-in provider.
const fixture: AgentProvider = {
  id: 'fixture', name: 'Fixture',
  async status() {
    return { ready: true, problem: '', command: '', models: [{ id: 'local', label: 'Scripted edit' }] };
  },
  async open(start) {
    return {
      async send() {
        const edit = await start.call('edit_source', {
          summary: 'Rename water heading',
          edits: [{ file: 'app.contract', old: 'text "Water"', new: 'text "Water intake"' }],
        });
        start.emit({ type: 'done', error: edit.error ? edit.text : undefined });
      },
      interrupt() {}, stop() {},
    };
  },
};

export async function chatService(provider: string, origin: string, dir: string) {
  const selected = provider === 'codex' ? (await import('../../tools/agent-codex')).codex
    : provider === 'claude' ? (await import('../../tools/agent-claude')).claude : fixture;
  return new AgentService({
    providers: [selected],
    async open(url) {
      if (url !== origin) throw Error('Chat check requires the paired Ember app.');
      const app = await openApp(url);
      if (app.dir !== dir) throw Error('Chat check requires the disposable Ember copy.');
      return app;
    },
  });
}
