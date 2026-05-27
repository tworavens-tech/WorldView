import subprocess, os, time, sys

os.chdir(r'C:/Users/Simon/Documents/GitHub/worldview')

# Start server as detached process on Windows
proc = subprocess.Popen(
    ['node', '--env-file=server/.env', 'server/index.js'],
    stdout=open('server.out', 'w'),
    stderr=open('server.err', 'w'),
    creationflags=subprocess.CREATE_NEW_PROCESS_GROUP
)
print(f"Server PID: {proc.pid}")
time.sleep(5)

out = open('server.out').read()
err = open('server.err').read()
print("--- STDOUT ---")
print(out[-500:] if len(out) > 500 else out)
print("--- STDERR ---")
print(err[-500:] if len(err) > 500 else err)
