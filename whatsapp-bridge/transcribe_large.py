#!/usr/bin/env python3
import sys, json, wave, os
from vosk import Model, KaldiRecognizer

MODEL_PATH = '/mnt/c/Users/Simon/Documents/GitHub/worldview/whatsapp-bridge/vosk-model-de-tuda-0.6-900k'

if len(sys.argv) < 2:
    print(json.dumps({"error":"need audio file path"}), file=sys.stderr)
    sys.exit(1)

audio_path = sys.argv[1]

# Convert ogg to wav if needed
wav_path = audio_path
if audio_path.endswith('.ogg'):
    wav_path = audio_path + '.wav'
    os.system(f"ffmpeg -y -i {audio_path} -ar 16000 -ac 1 -c:a pcm_s16le {wav_path} 2>/dev/null")

if not os.path.exists(wav_path):
    print(json.dumps({"error":"wav not found"}), file=sys.stderr)
    sys.exit(1)

model = Model(MODEL_PATH)
wf = wave.open(wav_path, "rb")
rec = KaldiRecognizer(model, wf.getframerate())
rec.SetWords(True)

while True:
    data = wf.readframes(4000)
    if len(data) == 0:
        break
    rec.AcceptWaveform(data)

result = json.loads(rec.FinalResult())
text = result.get('text', '')
print(json.dumps({"text": text, "file": audio_path}))

# Cleanup temp wav
if wav_path != audio_path and os.path.exists(wav_path):
    os.remove(wav_path)
