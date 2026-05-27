#!/usr/bin/env python3
"""operator_bridge.py — Reads WhatsApp Review Queue, notifies Hermes via Telegram msg file.
    Run this as a cronjob or in background to bridge incoming voice reviews to Hermes.
"""
import json, os, sys, time, glob
from pathlib import Path

REVIEW_DIR = Path('/mnt/c/Users/Simon/F.R.I.D.A.Y/WhatsApp Inbox/Review')
STATE_FILE = Path('/tmp/operator_bridge_seen.json')

# File to write Telegram-ready notifications
NOTIFY_FILE = Path('/tmp/whatsapp_operator_notifications.txt')

def load_seen():
    if STATE_FILE.exists():
        return set(json.load(open(STATE_FILE)))
    return set()

def save_seen(seen):
    with open(STATE_FILE, 'w') as f:
        json.dump(list(seen), f)

def check_reviews():
    seen = load_seen()
    new_reviews = []
    
    for review_file in sorted(REVIEW_DIR.glob('review_*.json')):
        uid = review_file.stem.replace('review_', '')
        if uid in seen:
            continue
        
        data = json.load(open(review_file, encoding='utf-8'))
        if data.get('status') == 'pending':
            new_reviews.append(data)
            seen.add(uid)
    
    save_seen(seen)
    return new_reviews

def notify(new_reviews):
    """Write notifications to a file that Hermes can read/send via Telegram."""
    if not new_reviews:
        return
    
    with open(NOTIFY_FILE, 'a', encoding='utf-8') as f:
        for r in new_reviews:
            sender = r.get('sender', 'unknown')
            text = r.get('transcript', '(kein Text)')
            uid = r.get('uid', 'xxxx')
            f.write(f"\n{'='*40}\n")
            f.write(f"🎙️ NEUE WHATSAPP VOICE von {sender}\n")
            f.write(f"📝 Transkription: {text}\n")
            f.write(f"🆔 Review-ID: {uid}\n")
            f.write(f"➡️  Antworten mit: /wa_reply {uid} \"Deine Antwort hier\"\n")
            f.write(f"{'='*40}\n")
    
    print(f"📢 {len(new_reviews)} neue Review(s) geschrieben nach {NOTIFY_FILE}")

if __name__ == '__main__':
    if not REVIEW_DIR.exists():
        print(f"Review dir not found: {REVIEW_DIR}")
        sys.exit(0)
    
    reviews = check_reviews()
    notify(reviews)
    print(f"Checked {REVIEW_DIR}, found {len(reviews)} new pending reviews.")
