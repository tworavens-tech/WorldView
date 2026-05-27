@echo off
cd /d C:\Users\Simon\Documents\GitHub\worldview
node --env-file=server/.env server/index.js > server.out 2> server.err
