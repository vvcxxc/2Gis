@echo off
cd /d d:\360MoveData\Users\vvcxxc\Desktop\111\crawler
set DELAY=2000
start "2gis-crawl" /min cmd /c "node crawl-http.js > ..\_full.log 2> ..\_full.err.log"
