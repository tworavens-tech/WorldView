#!/usr/bin/env python3
"""Auto-Reply Bot — Smart Ollama Text Only. Uses Windows Ollama via WSL host IP."""
import json, os, sys, wave, subprocess, requests
from vosk import Model, KaldiRecognizer

MODEL_PATH = '/mnt/c/Users/Simon/Documents/GitHub/worldview/whatsapp-bridge/vosk-model-de-tuda-0.6-900k'
# Fallback to small model if big model fails
SMALL_MODEL = '/mnt/c/Users/Simon/Documents/GitHub/worldview/whatsapp-bridge/vosk-model'
API_BASE   = 'http://localhost:3002'
# Ollama runs on Windows Desktop, accessible via WSL host IP
OLLAMA_URL = 'http://172.20.192.1:11434/api/generate'

PERSONA = (
    "Du bist Simon. Schreibe kurz, locker und persönlich auf Deutsch. "
    "Benutze 'du', manchmal ein Emoji, und kling natürlich wie jemand der gerade auf WhatsApp antwortet. "
    "Wenn jemand dich fragt wann etwas ist, antworte präzise. "
    "Wenn es eine Erinnerung ist, sag einfach 'Danke für die Erinnerung!' oder so. "
    "Maximal 2-3 Sätze. Kein Roboter-Ton."
)

def transcribe(audio_path):
    """Transcribe with big Vosk model, fallback to small if needed."""
    wav_path = audio_path + '.wav'
    subprocess.run(
        ['ffmpeg', '-y', '-i', audio_path, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav_path],
        capture_output=True, timeout=30
    )
    if not os.path.exists(wav_path) or os.path.getsize(wav_path) == 0:
        return "(unverständlich)"
    
    # Try big model first
    for model_path in [MODEL_PATH, SMALL_MODEL]:
        try:
            model = Model(model_path)
            wf = wave.open(wav_path, "rb")
            rec = KaldiRecognizer(model, wf.getframerate())
            while True:
                data = wf.readframes(4000)
                if len(data) == 0: break
                rec.AcceptWaveform(data)
            result = json.loads(rec.FinalResult())
            text = result.get('text', '')
            wf.close()
            if text.strip():
                os.remove(wav_path)
                return text
        except Exception as e:
            print(f"Model {model_path} failed: {e}", file=sys.stderr)
            continue
    
    os.remove(wav_path)
    return "(unverständlich)"

def generate_smart_reply(text):
    """Call Windows Ollama for smart German reply. Returns text reply."""
    prompt = f"{PERSONA}\n\nNachricht von jemandem: \"{text}\"\n\nDeine Antwort:"
    try:
        r = subprocess.run(
            ['curl', '-s', '--max-time', '30', '-X', 'POST', OLLAMA_URL,
             '-H', 'Content-Type: application/json',
             '-d', json.dumps({"model": "qwen2.5:3b", "prompt": prompt,
                               "stream": False, "options": {"temperature": 0.7, "num_predict": 200}})],
            capture_output=True, text=True, timeout=35
        )
        data = json.loads(r.stdout)
        reply = data.get('response', '').strip()
        if reply and len(reply) > 3:
            # Remove any quotes if the model wraps the answer
            reply = reply.strip('"').strip("'")
            return reply
    except Exception as e:
        print(f"Ollama error: {e}")
    
    # Offline fallback: contextual but human-like
    t = text.lower()
    if any(x in t for x in ['hallo', 'hi', 'guten']):
        return "Hallo! Schön von dir zu hören. Was gibt's?"
    if any(x in t for x in ['termin', 'schule', 'arbeit', 'besprechung']):
        return "Danke für die Erinnerung! Ich hab's mir notiert."
    if any(x in t for x in ['danke', 'vielen dank']):
        return "Gerne! 🙂"
    if any(x in t for x in ['tschüss', 'bye', 'bis']):
        return "Bis dann!"
    return "Alles klar, danke für die Nachricht!"

def send_text(number, text):
    """Send text reply via WhatsApp API."""
    payload = {"number": number, "text": text}
    try:
        r = requests.post(f'{API_BASE}/send', json=payload, timeout=30)
        return r.status_code == 200 and r.json().get('success')
    except Exception:
        return False

def process_voice(voice_file, sender):
    """Full pipeline: transcribe → smart reply (Ollama) → send text"""
    print(f"🎙️ Voice from {sender}")
    
    # 1. Transcribe
    print("   Transcribing...")
    text = transcribe(voice_file)
    print(f"   📝: '{text}'")
    
    # 2. Generate smart reply via Ollama
    print("   Generating smart reply via Ollama...")
    reply = generate_smart_reply(text)
    print(f"   💬: {reply}")
    
    # 3. Send text
    print("   Sending text reply...")
    sent = send_text(sender, reply)
    print(f"   {'✅ Sent' if sent else '❌ Failed'}")
    
    # Cleanup
    try: os.remove(voice_file)
    except: pass
    
    return sent

def process_text(sender, text):
    """Smart reply to text message."""
    print(f"📝 Text from {sender}: '{text[:80]}'")
    reply = generate_smart_reply(text)
    print(f"   💬: {reply}")
    print("   Sending text reply...")
    sent = send_text(sender, reply)
    print(f"   {'✅ Sent' if sent else '❌ Failed'}")
    return sent

def process_text_file(text_file, sender):
    """Read text from file and reply."""
    with open(text_file, 'r', encoding='utf-8') as f:
        text = f.read()
    try: os.remove(text_file)
    except: pass
    return process_text(sender, text)

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print("Usage: auto_reply.py <voice_file> <sender_jid>", file=sys.stderr)
        print("       auto_reply.py --text-file <path> <sender_jid>", file=sys.stderr)
        sys.exit(1)
    
    if sys.argv[1] == '--text-file':
        if len(sys.argv) < 4:
            print("Usage: auto_reply.py --text-file <path> <sender_jid>", file=sys.stderr)
            sys.exit(1)
        success = process_text_file(sys.argv[2], sys.argv[3])
    else:
        if len(sys.argv) < 3:
            print("Usage: auto_reply.py <voice_file> <sender_jid>", file=sys.stderr)
            sys.exit(1)
        success = process_voice(sys.argv[1], sys.argv[2])
    sys.exit(0 if success else 1)
