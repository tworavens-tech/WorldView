#!/usr/bin/env python3
"""Voice Reply Watchdog - monitors bot logs and auto-replies"""
import subprocess, os, time, re, sys

LOG_FILE = '/tmp/wa_final.log'
BRIDGE_DIR = '/mnt/c/Users/Simon/Documents/GitHub/worldview/whatsapp-bridge'
PYTHON = f'{BRIDGE_DIR}/venv/bin/python'
REPLY_SCRIPT = f'{BRIDGE_DIR}/auto_reply.py'

def tail_log():
    """Generator that yields new lines from log file"""
    if not os.path.exists(LOG_FILE):
        print(f"Waiting for {LOG_FILE}...")
        while not os.path.exists(LOG_FILE):
            time.sleep(1)
    
    with open(LOG_FILE, 'r') as f:
        # Seek to end
        f.seek(0, 2)
        while True:
            line = f.readline()
            if not line:
                time.sleep(0.5)
                continue
            yield line

def process_voice(sender, voice_file):
    """Run the auto-reply pipeline"""
    print(f"\n🎙️ Auto-replying to {sender}")
    print(f"   File: {voice_file}")
    
    # Make absolute path if relative
    if voice_file.startswith('./'):
        voice_file = os.path.join(BRIDGE_DIR, voice_file[2:])
    
    if not os.path.exists(voice_file):
        print(f"   ❌ File not found: {voice_file}")
        return False
    
    # Run auto_reply.py
    r = subprocess.run(
        [PYTHON, REPLY_SCRIPT, voice_file, sender],
        capture_output=True, text=True, timeout=120,
        cwd=BRIDGE_DIR
    )
    
    if r.returncode == 0:
        print("   ✅ Auto-reply sent successfully!")
        return True
    else:
        print(f"   ❌ Auto-reply failed (exit {r.returncode})")
        if r.stderr:
            print(f"   Error: {r.stderr[:200]}")
        return False

def main():
    print("🔍 Voice Reply Watchdog started")
    print(f"   Monitoring: {LOG_FILE}")
    print(f"   Reply script: {REPLY_SCRIPT}")
    print("   Waiting for voice messages...\n")
    
    pattern = re.compile(r'\[WA\] VOICE_RECEIVED\s+(\S+)\s+(\S+)')
    processed = set()
    
    for line in tail_log():
        match = pattern.search(line)
        if match:
            sender = match.group(1)
            voice_file = match.group(2)
            
            # Skip already processed (by file path)
            if voice_file in processed:
                continue
            processed.add(voice_file)
            
            print(f"\n📩 New voice message detected!")
            print(f"   From: {sender}")
            print(f"   File: {voice_file}")
            
            # Process in background so we don't block log tailing
            subprocess.Popen(
                [PYTHON, REPLY_SCRIPT, voice_file, sender],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                cwd=BRIDGE_DIR
            )
            print("   🚀 Auto-reply pipeline launched")

if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print("\n👋 Watchdog stopped")
        sys.exit(0)
