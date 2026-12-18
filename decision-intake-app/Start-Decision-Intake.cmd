@echo off
chcp 65001 >nul
title โปรแกรมสนับสนุนนิติกร จัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Decision-Intake.ps1"
