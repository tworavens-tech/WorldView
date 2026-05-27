#!/usr/bin/env python3
"""Auto-Archive: WhatsApp messages → Obsidian Vault (with .ics calendar export)
    Runs automatically when any text message arrives. 100% offline.
"""
import json, os, sys, re, subprocess, datetime, uuid, hashlib
from pathlib import Path

VAULT = '/mnt/c/Users/Simon/F.R.I.D.A.Y'
INBOX   = Path(VAULT) / 'WhatsApp Inbox'
CALENDAR = Path(VAULT) / 'WhatsApp Kalender'
TASKS    = Path(VAULT) / 'Aufgaben'
LOG_FILE = '/tmp/archive.log'

def log(msg):
    t = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    with open(LOG_FILE, 'a', encoding='utf-8') as f:
        f.write(f'[{t}] {msg}\n')
    print(msg)

def classify_message(text):
    """Keyword-based classification for TERMIN / TODO / NOTIZ. 100% offline."""
    t = text.lower().strip()
    
    # --- TERMIN detection ---
    date_words = ['morgen', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 
                  'samstag', 'sonntag', 'wochenende', 'nächste woche', 'übermorgen',
                  'um .+ uhr', 'ab .+', 'am ', 'bald', 'gleich', 'jetzt', 'heute abend',
                  'morgen früh', 'termine', 'termin', 'besprechung', 'treffen', 'abholen']
    time_patterns = re.findall(r'(\d{1,2})[:h](\d{0,2})', t)
    
    is_termin = False
    title = "Termin"
    dt = ""
    
    # Check for explicit time + date words
    for dw in date_words:
        if re.search(dw, t):
            is_termin = True
            break
    if time_patterns:
        is_termin = True
    
    if is_termin:
        # Extract time from text
        hour, minute = 12, 0
        for h, m in time_patterns:
            hour = int(h)
            minute = int(m) if m else 0
        
        # Determine date
        now = datetime.datetime.now()
        day_offset = 0
        if 'übermorgen' in t:
            day_offset = 2
        elif 'morgen' in t and 'nächste woche' not in t:
            day_offset = 1
        elif 'nächste woche' in t:
            day_offset = 7 - now.weekday()
        elif any(d in t for d in ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag']):
            days = ['montag','dienstag','mittwoch','donnerstag','freitag','samstag','sonntag']
            target = next(d for d in days if d in t)
            target_idx = days.index(target)
            day_offset = (target_idx - now.weekday()) % 7
            if day_offset == 0:
                day_offset = 7  # assume next week if same day mentioned
        
        target_dt = now + datetime.timedelta(days=day_offset)
        target_dt = target_dt.replace(hour=hour, minute=minute, second=0, microsecond=0)
        dt = target_dt.strftime('%Y-%m-%dT%H:%M')
        
        # Derive title from first sentence or key phrase
        title_match = re.search(r'([^.]{5,40})', text)
        title = title_match.group(1).strip() if title_match else "Termin"
        
        return {"type": "TERMIN", "title": title, "datetime": dt, "description": text}
    
    # --- TODO detection ---
    todo_triggers = ['vergiss nicht', 'denk dran', 'merke dir', 'to do', 'todo', 
                     'aufgabe', 'musst du', 'solltest du', 'erledigen',
                     'bring mit', 'kauf', 'hol', 'erinner', 'check mal', 'schick']
    for trigger in todo_triggers:
        if trigger in t:
            title = text.strip()[:50]
            if len(text) > 50:
                title += "..."
            return {"type": "TODO", "title": title, "datetime": "", "description": text}
    
    # --- NOTIZ (default) ---
    title = text.strip()[:40]
    if len(text) > 40:
        title += "..."
    return {"type": "NOTIZ", "title": title, "datetime": "", "description": text}

def create_ics_event(uid, title, start_dt, end_dt, description, sender):
    """Generate an .ics calendar file for easy Google Calendar import."""
    CALENDAR.mkdir(parents=True, exist_ok=True)
    
    dtstamp = datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ')
    start_str = start_dt.strftime('%Y%m%dT%H%M%SZ')
    end_str = end_dt.strftime('%Y%m%dT%H%M%SZ')
    desc_escaped = description.replace('\n', '\\n')
    
    ics = f"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//WhatsApp Bot//DE
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
DTSTART:{start_str}
DTEND:{end_str}
DTSTAMP:{dtstamp}
UID:{uid}
SUMMARY:{title}
DESCRIPTION:{desc_escaped}
ORGANIZER;CN={sender}:mailto:no-reply@whatsapp.local
END:VEVENT
END:VCALENDAR
"""
    ics_file = CALENDAR / f"{uid}.ics"
    with open(ics_file, 'w', encoding='utf-8') as f:
        f.write(ics)
    log(f"ICS created: {ics_file}")
    return str(ics_file)

def save_to_obsidian(sender, text, timestamp, classification=None):
    """Save message to Obsidian vault in daily note per sender."""
    INBOX.mkdir(parents=True, exist_ok=True)
    
    sender_clean = re.sub(r'[^\w\s-]', '', sender.split('@')[0]).strip() or 'Unknown'
    sender_dir = INBOX / sender_clean
    sender_dir.mkdir(exist_ok=True)
    
    date_str = timestamp.strftime('%Y-%m-%d')
    note_file = sender_dir / f'{date_str}.md'
    
    time_str = timestamp.strftime('%H:%M')
    entry = f"\n- **{time_str}**: {text}"
    
    if classification and classification.get('type') != 'NOTIZ':
        entry += f"  `#{classification['type']}`"
    
    if note_file.exists():
        with open(note_file, 'a', encoding='utf-8') as f:
            f.write(entry + '\n')
    else:
        header = f"# Nachrichten von {sender_clean} – {date_str}\n\n"
        if classification:
            header += f"> **Klassifizierung**: {classification['type']} – {classification.get('title', '')}\n\n"
        header += "---\n\n"
        with open(note_file, 'w', encoding='utf-8') as f:
            f.write(header + entry + '\n')
    
    log(f"Obsidian: {note_file}")
    return str(note_file)

def save_task(text, sender, timestamp, classification):
    TASKS.mkdir(parents=True, exist_ok=True)
    tasks_file = TASKS / 'Aufgaben aus WhatsApp.md'
    
    task_line = f"\n- [ ] {classification.get('title', text)} (von {sender.split('@')[0]} am {timestamp.strftime('%Y-%m-%d')})"
    
    if not tasks_file.exists():
        with open(tasks_file, 'w', encoding='utf-8') as f:
            f.write("# Aufgaben aus WhatsApp\n\n")
    
    with open(tasks_file, 'a', encoding='utf-8') as f:
        f.write(task_line + '\n')
    log(f"Task: {tasks_file}")

def process_message(text, sender, timestamp_iso):
    """Main pipeline: classify → Obsidian → Calendar .ics → Tasks"""
    try:
        timestamp = datetime.datetime.fromisoformat(timestamp_iso)
    except:
        timestamp = datetime.datetime.now()
    
    log(f"Processing message from {sender}: {text[:60]}...")
    
    # 1. Classify
    cls = classify_message(text)
    log(f"Classification: {cls}")
    
    # 2. Always save to Obsidian
    obsidian_path = save_to_obsidian(sender, text, timestamp, cls)
    
    # 3. If TERMIN → create .ics file (importable to Google Calendar)
    if cls.get('type') == 'TERMIN' and cls.get('datetime'):
        try:
            start_dt = datetime.datetime.fromisoformat(cls['datetime'])
        except:
            start_dt = timestamp + datetime.timedelta(hours=1)
        end_dt = start_dt + datetime.timedelta(hours=1)
        
        event_uid = hashlib.sha256(f"{sender}{text}{timestamp}".encode()).hexdigest()[:16]
        create_ics_event(
            uid=event_uid,
            title=cls.get('title', 'Termin'),
            start_dt=start_dt,
            end_dt=end_dt,
            description=cls.get('description', text),
            sender=sender.split('@')[0]
        )
    
    # 4. If TODO → save to tasks
    if cls.get('type') == 'TODO':
        save_task(text, sender, timestamp, cls)
    
    # 5. If longer note → also create standalone note
    if cls.get('type') == 'NOTIZ' and len(text) > 50:
        notes_dir = INBOX / 'Wichtige Notizen'
        notes_dir.mkdir(parents=True, exist_ok=True)
        note_hash = hashlib.sha256(text.encode()).hexdigest()[:8]
        note_file = notes_dir / f"{cls.get('title', 'Notiz')[:30]}_{note_hash}.md"
        with open(note_file, 'w', encoding='utf-8') as f:
            f.write(f"# {cls.get('title', 'WhatsApp Notiz')}\n\n")
            f.write(f"**Absender:** {sender}\n")
            f.write(f"**Datum:** {timestamp.strftime('%Y-%m-%d %H:%M')}\n\n")
            f.write(f"{text}\n")
        log(f"Note: {note_file}")
    
    log("Done.\n")
    return True

if __name__ == '__main__':
    if len(sys.argv) < 4:
        print(f"Usage: {sys.argv[0]} <text> <sender_jid> <timestamp_iso>", file=sys.stderr)
        sys.exit(1)
    
    text = sys.argv[1]
    sender = sys.argv[2]
    timestamp_iso = sys.argv[3]
    
    process_message(text, sender, timestamp_iso)
