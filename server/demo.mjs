// Fake Orcas for trying the dashboard without the plugin: three devs whose agents cycle through every
// state the plugin reports.  node server/demo.mjs [http://localhost:8787]
const URL_ = process.argv[2] ?? 'http://localhost:8787'
const TOKEN = process.env.TOKEN ?? ''
const STATES = ['working', 'waiting', 'happy', 'idle', 'oops', 'idle']
// These two never change, so the rooms fill: the chill room after a minute, the war room after thirty.
const HELD = { 'infra · terraform': 'working', 'web · dark mode': 'idle' }

const devs = [
  { instanceId: 'demo-ana', name: 'Ana', agents: ['main · fix login', 'billing · refactor', 'docs · README'] },
  { instanceId: 'demo-bo', name: 'Bo', agents: ['api · rate limits', 'web · dark mode'] },
  { instanceId: 'demo-cy', name: 'Cy', agents: ['infra · terraform'] },
].map((d, i) => ({ ...d, session: 70 - i * 20, weekly: 40 - i * 10, agents: d.agents.map((label, i) => ({ key: `${d.instanceId}-${i}`, label, step: i * 2, seq: 0, helpers: [] })) }))

function advance(a) {
  a.step = (a.step + 1) % STATES.length
  const s = HELD[a.label] ?? STATES[a.step]
  if (s === 'happy' || s === 'oops') a.seq++
  a.isWorking = s === 'working' || s === 'waiting'
  a.activity = s === 'waiting' ? 'waiting' : 'working'
  a.blip = s === 'happy' || s === 'oops' ? s : a.blip
  // A working agent sometimes runs subagents, which finish and leave a few steps later.
  a.helpers = s === 'working' && Math.random() < 0.7
    ? [{ id: `h${Date.now()}`, activity: 'working', blip: null, seq: 0, isDone: false }, { id: `g${Date.now()}`, activity: 'working', blip: null, seq: 0, isDone: false }].slice(0, 1 + (a.seq % 2))
    : a.helpers.filter((h) => !h.isDone).map((h) => ({ ...h, isDone: true, blip: 'happy', seq: 1 }))
}

async function send() {
  for (const d of devs) {
    const body = { instanceId: d.instanceId, name: d.name, session: d.session, weekly: d.weekly, agents: d.agents.map(({ step, ...a }) => a) }
    await fetch(`${URL_}/api/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(TOKEN && { authorization: `Bearer ${TOKEN}` }) },
      body: JSON.stringify(body),
    }).catch((e) => console.error(e.message))
  }
}

for (const d of devs) for (const a of d.agents) advance(a)
await send()
setInterval(async () => {
  const d = devs[Math.floor(Math.random() * devs.length)]
  advance(d.agents[Math.floor(Math.random() * d.agents.length)])
  d.session = Math.min(100, d.session + Math.floor(Math.random() * 4)) // so the ranking reshuffles now and then
  await send()
}, 1500)
