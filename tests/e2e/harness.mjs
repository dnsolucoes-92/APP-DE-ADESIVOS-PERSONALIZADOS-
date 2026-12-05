// Infra dos testes de interface: servidor estático para dist/ e um DUBLÊ
// da plataforma de artifacts (window.claude) com banco em memória.
// O dublê imita só a superfície que o Store usa (db/user); ele NÃO prova
// que a plataforma real se comporta igual — isso continua sendo verificado
// no próprio artifact publicado.
import { createRequire } from 'node:module';
export { startServer } from '../../scripts/serve.mjs';

// require (e não import) para achar tanto a dependência do projeto quanto
// uma instalação global do Playwright.
const { chromium } = createRequire(import.meta.url)('playwright');

export async function launch() {
  return chromium.launch();
}

/* Script injetado antes da página: define window.claude com db em memória.
 * `seed` é um objeto { 'colecao/id': doc, 'org/profile': doc }. */
export function platformStub({ seed = {}, isOwner = true, canEdit = true, canWrite = true, userId = 'u_owner' } = {}) {
  return `(() => {
    const store = new Map(Object.entries(${JSON.stringify(seed)}));
    window.__db = store;
    const snapDoc = (p) => { const d = store.get(p); return { id: p.split('/').pop(), exists: d !== undefined, data: () => d && JSON.parse(JSON.stringify(d)) }; };
    const db = {
      collection: (c) => ({ get: async () => [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === 2).map(snapDoc) }),
      doc: (p) => ({
        get: async () => snapDoc(p),
        set: async (v) => { store.set(p, JSON.parse(JSON.stringify(v))); },
        delete: async () => { store.delete(p); }
      })
    };
    const user = {
      id: async () => ${JSON.stringify(userId)}, isOwner: async () => ${isOwner}, canEdit: async () => ${canEdit},
      can: async () => ${canWrite}, profiles: async () => ({}), search: async () => []
    };
    window.claude = { use: async (name) => (name === 'db' ? db : name === 'user' ? user : null) };
  })();`;
}
