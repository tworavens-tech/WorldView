import 'dotenv/config';
import { execSync, exec } from 'child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { platform } from 'os';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const WORLDVIEW_API_URL = process.env.WORLDVIEW_API_URL || 'http://localhost:3001';
const WORLDVIEW_API_KEY = process.env.WORLDVIEW_API_KEY || '';
const OPENCLAW_BASE_URL = process.env.OPENCLAW_BASE_URL || '';
const OPENCLAW_API_KEY = process.env.OPENCLAW_API_KEY || '';
const OPENCLAW_MODEL = process.env.OPENCLAW_MODEL || 'gpt-oss:120b';
const TELEGRAM_ALLOWED_CHAT_IDS = (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

const IS_WIN = platform() === 'win32';

if (!TELEGRAM_BOT_TOKEN) {
  console.error('[Telegram] TELEGRAM_BOT_TOKEN missing');
  process.exit(1);
}

const apiBase = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;
let offset = 0;

function isAllowed(chatId) {
  if (TELEGRAM_ALLOWED_CHAT_IDS.length === 0) return true;
  return TELEGRAM_ALLOWED_CHAT_IDS.includes(String(chatId));
}

async function tg(method, body) {
  const r = await fetch(`${apiBase}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}

// ── Tool definitions for OpenClaw ──────────────────────────────────────
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'shell_exec',
      description: 'Führt einen Shell-Befehl auf dem lokalen Computer aus und gibt stdout/stderr zurück. Max 30 Sekunden Timeout.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Der auszuführende Befehl' },
          timeout: { type: 'number', description: 'Timeout in Sekunden (1-60, default 15)' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_app',
      description: 'Öffnet eine Anwendung auf dem Computer. Windows: Name oder Pfad. Beispiele: "notepad", "chrome", "explorer", "code"',
      parameters: {
        type: 'object',
        properties: {
          app: { type: 'string', description: 'Anwendungsname oder Pfad' },
          args: { type: 'string', description: 'Optionale Argumente' },
        },
        required: ['app'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_url',
      description: 'Öffnet eine URL im Standardbrowser',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Die zu öffnende URL' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Liest den Inhalt einer lokalen Datei und gibt ihn zurück',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Pfad zur Datei' },
          lines: { type: 'number', description: 'Max Anzahl Zeilen (default 100)' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Schreibt Text in eine lokale Datei (überschreibt vorhandene Datei)',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Pfad zur Datei' },
          content: { type: 'string', description: 'Zu schreibender Inhalt' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Listet den Inhalt eines Verzeichnisses auf',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Verzeichnispfad (default: aktuelles Verzeichnis)' },
          recursive: { type: 'boolean', description: 'Rekursiv? (default: false, max Tiefe 3)' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'system_info',
      description: 'Gibt Systeminformationen zurück: OS, CPU, RAM, Festplattenplatz, Uptime',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'process_list',
      description: 'Listet laufende Prozesse auf (gefiltert nach Name falls angegeben)',
      parameters: {
        type: 'object',
        properties: {
          filter: { type: 'string', description: 'Filter nach Prozessname (optional)' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kill_process',
      description: 'Beendet einen Prozess nach PID oder Namen',
      parameters: {
        type: 'object',
        properties: {
          pid: { type: 'number', description: 'PID des Prozesses' },
          name: { type: 'string', description: 'Prozessname (alternativ zu PID)' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'worldview_status',
      description: 'Fragt den WorldView-Server-Status ab: Latenz, aktive Feeds, Cache',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'worldview_camera',
      description: 'Sucht CCTV-Kameras nach Ort oder Name in WorldView',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Suchbegriff (Ort, Name, etc.)' },
        },
        required: ['query'],
      },
    },
  },
];

// ── Tool execution ────────────────────────────────────────────────────
function execCommand(cmd, timeoutSec = 15) {
  try {
    const out = execSync(cmd, {
      timeout: Math.min(timeoutSec, 60) * 1000,
      encoding: 'utf8',
      maxBuffer: 512 * 1024,
      windowsHide: true,
      shell: IS_WIN ? 'powershell.exe' : '/bin/bash',
    });
    return { ok: true, stdout: out.slice(0, 8000), stderr: '' };
  } catch (e) {
    return {
      ok: false,
      stdout: (e.stdout || '').slice(0, 4000),
      stderr: (e.stderr || e.message || '').slice(0, 4000),
      exitCode: e.status,
    };
  }
}

const toolHandlers = {
  shell_exec(args) {
    const timeout = Math.max(1, Math.min(60, args.timeout || 15));
    return execCommand(args.command, timeout);
  },

  open_app(args) {
    const cmd = IS_WIN
      ? `Start-Process '${args.app}' ${args.args ? `-ArgumentList '${args.args}'` : ''}`
      : `open ${args.app}${args.args ? ` ${args.args}` : ''}`;
    return execCommand(cmd, 10);
  },

  open_url(args) {
    const cmd = IS_WIN ? `Start-Process '${args.url}'` : `open '${args.url}'`;
    return execCommand(cmd, 10);
  },

  read_file(args) {
    const p = resolve(args.path);
    if (!existsSync(p)) return { ok: false, error: `Datei nicht gefunden: ${p}` };
    try {
      const content = readFileSync(p, { encoding: 'utf8' });
      const lines = content.split('\n').slice(0, args.lines || 100);
      return { ok: true, content: lines.join('\n').slice(0, 8000), path: p };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },

  write_file(args) {
    const p = resolve(args.path);
    try {
      writeFileSync(p, args.content, { encoding: 'utf8' });
      return { ok: true, written: args.content.length, path: p };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },

  list_dir(args) {
    const p = resolve(args.path || '.');
    if (!existsSync(p)) return { ok: false, error: `Verzeichnis nicht gefunden: ${p}` };
    try {
      const entries = readdirSync(p).map((name) => {
        const full = join(p, name);
        try {
          const s = statSync(full);
          return { name, type: s.isDirectory() ? 'dir' : 'file', size: s.size };
        } catch {
          return { name, type: '?', size: 0 };
        }
      });
      return { ok: true, path: p, entries: entries.slice(0, 200) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },

  system_info() {
    const os = IS_WIN ? 'Windows' : 'Linux/Mac';
    const info = execCommand('systeminfo | findstr /C:"OS" /C:"Processor" /C:"Total Physical Memory" /C:"Available Physical Memory"', 10);
    return {
      ok: true,
      platform: os,
      hostname: execCommand('hostname', 5).stdout?.trim() || 'unknown',
      arch: process.arch,
      cpuCount: (require('os')).cpus().length,
      freeMemGB: ((require('os')).freemem() / 1073741824).toFixed(1),
      totalMemGB: ((require('os')).totalmem() / 1073741824).toFixed(1),
      uptimeHours: ((require('os')).uptime() / 3600).toFixed(1),
      disk: info.stdout?.slice(0, 2000) || info.stderr?.slice(0, 500) || 'n/a',
    };
  },

  process_list(args) {
    const cmd = IS_WIN
      ? args.filter
        ? `Get-Process | Where-Object { $_.ProcessName -like '*${args.filter}*' } | Select-Object Id,ProcessName,CPU,WorkingSet64 -First 30 | Format-Table -AutoSize`
        : `Get-Process | Select-Object Id,ProcessName,CPU,WorkingSet64 -First 40 | Format-Table -AutoSize`
      : args.filter
        ? `ps aux | grep -i '${args.filter}' | head -30`
        : `ps aux | head -40`;
    return execCommand(cmd, 10);
  },

  kill_process(args) {
    if (args.pid) {
      const cmd = IS_WIN ? `Stop-Process -Id ${parseInt(args.pid)} -Force` : `kill ${parseInt(args.pid)}`;
      return execCommand(cmd, 10);
    }
    if (args.name) {
      const cmd = IS_WIN ? `Stop-Process -Name '${args.name}' -Force` : `pkill '${args.name}'`;
      return execCommand(cmd, 10);
    }
    return { ok: false, error: 'pid oder name erforderlich' };
  },

  async worldview_status() {
    const t0 = Date.now();
    try {
      const headers = {};
      if (WORLDVIEW_API_KEY) headers['x-api-key'] = WORLDVIEW_API_KEY;
      const r = await fetch(`${WORLDVIEW_API_URL}/api/health`, { headers });
      const data = await r.json();
      return { ok: true, latencyMs: Date.now() - t0, ...data };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - t0, error: e.message };
    }
  },

  async worldview_camera(args) {
    const headers = {};
    if (WORLDVIEW_API_KEY) headers['x-api-key'] = WORLDVIEW_API_KEY;
    try {
      const r = await fetch(`${WORLDVIEW_API_URL}/api/cctv`, { headers });
      const data = await r.json();
      const cams = Array.isArray(data?.cameras) ? data.cameras : [];
      const q = (args.query || '').trim().toLowerCase();
      const filtered = cams.filter((c) =>
        [c.name, c.region, c.countryName, c.country, c.source]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q)),
      );
      return { ok: true, count: filtered.length, cameras: filtered.slice(0, 5) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },
};

// ── OpenClaw with tool-use loop ───────────────────────────────────────
const SYSTEM_PROMPT = `Du bist PALANTIR, ein KI-Agent der direkten Zugriff auf den Computer des Benutzers hat.
Du kannst Tools aufrufen um echte Aktionen auszuführen.
Antworte IMMER auf Deutsch, klar und verständlich.
Wenn der Benutzer dich etwas fragt, überlege ob du ein Tool brauchst und rufe es auf.
Du darfst mehrere Tools nacheinander aufrufen wenn nötig.
Nachdem du die Tool-Ergebnisse hast, fasse sie für den Benutzer zusammen.
Sei vorsichtig bei zerstörerischen Befehlen (rm, del, format) und warne vorher.`;

async function askOpenClawWithTools(userText, maxRounds = 5) {
  if (!OPENCLAW_BASE_URL) throw new Error('OpenClaw URL fehlt');

  const headers = { 'Content-Type': 'application/json' };
  if (OPENCLAW_API_KEY) headers.Authorization = `Bearer ${OPENCLAW_API_KEY}`;

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userText },
  ];

  for (let round = 0; round < maxRounds; round++) {
    const r = await fetch(`${OPENCLAW_BASE_URL.replace(/\/$/, '')}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: OPENCLAW_MODEL,
        temperature: 0.3,
        messages,
        tools: TOOLS,
      }),
    });

    const data = await r.json();
    if (!r.ok) throw new Error(data?.error?.message || data?.error || `HTTP ${r.status}`);

    const choice = data?.choices?.[0];
    const assistantMsg = choice?.message;
    if (!assistantMsg) throw new Error('Keine Antwort von OpenClaw');

    messages.push(assistantMsg);

    if (!assistantMsg.tool_calls?.length) {
      return assistantMsg.content?.trim() || '(keine Antwort)';
    }

    for (const toolCall of assistantMsg.tool_calls) {
      const fnName = toolCall.function.name;
      const fnArgs = JSON.parse(toolCall.function.arguments || '{}');
      console.log(`[TOOL] ${fnName}(${JSON.stringify(fnArgs).slice(0, 200)})`);

      let result;
      const handler = toolHandlers[fnName];
      if (handler) {
        try {
          result = typeof handler(fnArgs) === 'object' && handler(fnArgs).then
            ? await handler(fnArgs)
            : handler(fnArgs);
        } catch (e) {
          result = { ok: false, error: e.message };
        }
      } else {
        result = { ok: false, error: `Unbekanntes Tool: ${fnName}` };
      }

      messages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(result).slice(0, 8000),
      });
    }
  }

  return 'Maximale Tool-Runden erreicht. Vorgang möglicherweise unvollständig.';
}

// ── Fallback: WorldView AI (no tool use) ──────────────────────────────
async function askWorldView(text) {
  const headers = { 'Content-Type': 'application/json' };
  if (WORLDVIEW_API_KEY) headers['x-api-key'] = WORLDVIEW_API_KEY;
  const r = await fetch(`${WORLDVIEW_API_URL}/api/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      messages: [
        { role: 'system', content: 'Antworte immer auf Deutsch, klar und leicht verständlich.' },
        { role: 'user', content: text },
      ],
    }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data.reply || '(no response)';
}

async function safeReply(text) {
  try {
    if (OPENCLAW_BASE_URL) {
      try {
        return await askOpenClawWithTools(text);
      } catch (e) {
        console.error('[Telegram] OpenClaw error, falling back:', e.message);
      }
    }
    return await askWorldView(text);
  } catch {
    return 'Der Datenzugriff ist gerade kurz gestört. Bitte in 10-20 Sekunden erneut versuchen.';
  }
}

// ── Telegram bot loop ─────────────────────────────────────────────────
async function run() {
  console.log('[Telegram] Bot started');
  console.log(`[Telegram] OpenClaw: ${OPENCLAW_BASE_URL || 'nicht konfiguriert'} (${OPENCLAW_MODEL})`);
  console.log(`[Telegram] Tools: ${TOOLS.length} verfügbar`);
  console.log(`[Telegram] Platform: ${IS_WIN ? 'Windows' : 'Unix'}`);

  while (true) {
    try {
      const updates = await tg('getUpdates', { timeout: 50, offset });
      if (!updates.ok) throw new Error(updates.description || 'getUpdates failed');

      for (const upd of updates.result || []) {
        offset = upd.update_id + 1;
        const message = upd.message;
        if (!message?.text) continue;
        const chatId = message.chat.id;
        if (!isAllowed(chatId)) {
          await tg('sendMessage', { chat_id: chatId, text: 'Nicht autorisiert.' });
          continue;
        }

        const text = message.text.trim();

        if (text === '/start') {
          const mode = OPENCLAW_BASE_URL ? `OpenClaw (${OPENCLAW_MODEL}) + Tool-Zugriff` : 'WorldView';
          const toolList = TOOLS.map((t) => t.function.name).join(', ');
          await tg('sendMessage', {
            chat_id: chatId,
            text: `PALANTIR aktiv.\nKI-Modus: ${mode}\n\nVerfügbare Tools:\n${toolList}\n\nFrag mich alles - ich kann direkt auf deinem Computer handeln.`,
          });
          continue;
        }

        if (text.toLowerCase() === '/tools') {
          const lines = TOOLS.map((t) => `• ${t.function.name}: ${t.function.description}`);
          await tg('sendMessage', { chat_id: chatId, text: `Verfügbare Tools:\n\n${lines.join('\n')}` });
          continue;
        }

        if (text.toLowerCase() === '/app') {
          const appUrl = process.env.WORLDVIEW_PUBLIC_URL || 'http://localhost:5173';
          await tg('sendMessage', {
            chat_id: chatId,
            text: `WorldView App-Link:\n${appUrl}`,
          });
          continue;
        }

        // All other messages go through OpenClaw with tool access
        try {
          await tg('sendMessage', { chat_id: chatId, text: '⏳ Wird ausgeführt...' });
          const reply = await safeReply(text);
          await tg('sendMessage', { chat_id: chatId, text: reply.slice(0, 3900) });
        } catch (e) {
          await tg('sendMessage', {
            chat_id: chatId,
            text: `Fehler: ${e.message?.slice(0, 200) || 'unbekannt'}`,
          });
        }
      }
    } catch (err) {
      console.error('[Telegram] Polling error:', err.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

run();