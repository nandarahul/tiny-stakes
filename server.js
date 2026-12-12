const http = require('node:http')
const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { randomBytes, randomUUID } = require('node:crypto')

function settle(tickets, winner) {
  const paid = tickets.filter(t => t.status === 'paid')
  const winners = paid.filter(t => t.side === winner)
  const pot = paid.reduce((sum,t) => sum + t.amount * 100, 0)
  const backing = winners.reduce((sum,t) => sum + t.amount, 0)
  if (!backing) {
    for (const t of paid) t.cents = t.amount * 100
  } else {
    // Allocate leftover cents by largest fractional share, then entry order.
    let remaining = pot
    for (const t of winners) {
      t.cents = Math.floor(pot * t.amount / backing)
      remaining -= t.cents
    }
    winners.sort((a,b) => (pot*b.amount % backing) - (pot*a.amount % backing) || a.id-b.id)
    for (const t of winners.slice(0,remaining)) t.cents++
  }
}

function createMarket(file, key) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS market (round TEXT, phase TEXT, version INTEGER);
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY, round TEXT, name TEXT, side TEXT, status TEXT,
      UNIQUE(round, name COLLATE NOCASE)
    );
  `)
  // Upgrade existing pools without changing their $10 stakes.
  const columns = db.prepare('PRAGMA table_info(tickets)').all().map(c => c.name)
  if (!columns.includes('amount')) db.exec('ALTER TABLE tickets ADD COLUMN amount INTEGER NOT NULL DEFAULT 10 CHECK(amount IN (5,10,20,50))')
  const current = () => db.prepare('SELECT * FROM market').get()
  if (!current()) db.prepare("INSERT INTO market VALUES (?, 'open', 0)").run(randomUUID())

  function snapshot(authorized) {
    const market = current()
    const tickets = db.prepare('SELECT id,name,side,status,amount FROM tickets WHERE round=? ORDER BY id').all(market.round)
    if (['boy','girl'].includes(market.phase)) {
      settle(tickets, market.phase)
    }
    if (!authorized) for (const t of tickets) delete t.status
    return {...market, tickets}
  }

  function change(input, authorized) {
    const {action, round, side, id, version} = input
    const state = current()
    if (round !== state.round) return 'The host started a new pool. Refresh and try again.'
    if (action === 'bet') {
      const name = typeof input.name === 'string' && input.name.trim().replace(/\s+/g,' ')
      if (!name || name.length > 36 || !['boy','girl'].includes(side)) return 'Enter a name and pick a side.'
      if (state.phase !== 'open') return 'Betting is closed.'
      const {amount = 10} = input
      if (![5,10,20,50].includes(amount)) return 'Select a valid bet amount.'
      // Version advances on every committed change, including removals and resets.
      // SQLite's default rowid could reuse the last deleted guest's receipt number.
      const result = db.prepare(`INSERT OR IGNORE INTO tickets(id,round,name,side,status,amount)
        VALUES (?, ?, ?, ?, 'pending', ?)`).run(state.version + 1,round,name,side,amount)
      if (!result.changes) return 'Name already used. Check the list or add a last initial.'
      return {id:Number(result.lastInsertRowid)}
    }
    if (!authorized) return 'Invalid host key.'
    // Stake and side cannot change. A later arrival need not invalidate a
    // payment, but the same round, unique ticket and pending status must match.
    const targetedPayment = action === 'pay' && Number.isSafeInteger(version) &&
      Number.isSafeInteger(id) && version >= id && version <= state.version
    if (!targetedPayment && version !== state.version) return 'The pool changed. Review it and try again.'
    const locked = state.phase === 'locked'
    if (['pay','remove'].includes(action) && (locked || state.phase === 'open') && Number.isSafeInteger(id)) {
      const sql = action === 'pay' ? "UPDATE tickets SET status='paid'" : 'DELETE FROM tickets'
      if (!db.prepare(sql+" WHERE id=? AND round=? AND status='pending'").run(id,round).changes) return 'Entry unavailable.'
    } else if (action === 'reset') {
      db.prepare("UPDATE market SET round=?, phase='open'").run(randomUUID())
    } else {
      const next = action === 'lock' && state.phase === 'open' ? 'locked'
        : action === 'reopen' ? 'open'
        : action === 'reveal' && locked && ['boy','girl'].includes(side) ? side : null
      if (!next) return 'Action unavailable.'
      if (action === 'reveal' && snapshot(authorized).tickets.some(t => t.status === 'pending')) return 'Resolve outstanding payments first.'
      db.prepare('UPDATE market SET phase=?').run(next)
    }
    return {}
  }

  const server = http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    const path = req.url.split('?')[0]
    const send = (status,data) => {
      res.writeHead(status,{'Content-Type':'application/json'})
      res.end(JSON.stringify(data))
    }
    try {
      if (req.method === 'GET' && ['/','/index.html','/host.html','/style.css','/app.js'].includes(path)) {
        const html = path === '/' || path.endsWith('.html')
        res.setHeader('Content-Type',html ? 'text/html; charset=utf-8' : path.endsWith('.js') ? 'text/javascript' : 'text/css')
        return res.end(fs.readFileSync(__dirname + (html ? '/index.html' : path)))
      }
      if (path !== '/api') return send(404,{error:'Unknown page'})
      const authorized = req.headers.authorization === 'Bearer '+key
      if (req.method === 'GET' && req.headers.authorization && !authorized) {
        return send(403,{error:'Host key changed. Sign in again.'})
      }
      if (req.method === 'GET') return send(200,snapshot(authorized))
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(400,{error:'Invalid request'})
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 2048) return send(413,{error:'Too large'})
      }
      const input = JSON.parse(body)
      if (input?.action === 'login') return authorized ? send(200,snapshot(authorized)) : send(403,{error:'Invalid host key.'})
      db.exec('BEGIN IMMEDIATE')
      const result = change(input || {}, authorized)
      if (typeof result === 'string') {
        db.exec('ROLLBACK')
        return send(409,{error:result})
      }
      db.exec('UPDATE market SET version=version+1; COMMIT')
      send(200,{...snapshot(authorized), ...result})
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      send(400,{error:'Could not process request. Check the list before retrying.'})
    }
  })
  server.on('close',()=>db.close())
  return server
}
module.exports = createMarket
module.exports.settle = settle
if (require.main === module) {
  const key = process.env.HOST_KEY || randomBytes(12).toString('hex')
  const port = Number(process.env.PORT || 5173)
  createMarket(process.env.DB_PATH || 'market.sqlite',key).listen(port,()=>{
    console.log('Guest http://localhost:'+port+'  Host http://localhost:'+port+'/host.html')
    if (!process.env.HOST_KEY) console.log('Private host key:',key)
  })
}
