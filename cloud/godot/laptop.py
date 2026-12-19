#!/usr/bin/env python3
r"""laptop.py — viết file .bat cho một máy Windows (laptop GPU) vẽ phần clip Godot của nó, ngoại tuyến, chạy lại được.

  python3 chia.py manifest.json --parts 20 --may laptop=0.35 --ra chia.json      # tách trọn cảnh cho laptop
  python3 laptop.py chia.json --may laptop --out SIM-T02-godot-v1 --ra laptop-T02   # → laptop-T02.bat + laptop-T02-clip.txt

- Mỗi dòng "call :don" = một ĐƠN VỊ (một lần mở Godot trên một cảnh: các clip liền nhau, như máy GitHub).
- Ra: <RA>\\<file>.mp4 + <file>.json — đúng tên như máy GitHub đẩy lên Release "godot-<out>". Khi có mạng: tải cả thư mục
  RA lên Release đó (trang Releases → Edit → kéo thả, hoặc gh release upload); trạm thấy clip đã có thì bỏ.
- Clip đã có <file>.mp4 + <file>.json thì bỏ (tắt máy giữa chừng, mở lại .bat là làm tiếp).
- Không xoá gì trên máy (luật laptop): khung PNG để ở <RA>\_khung\<đơn vị>\ (~2,7 MB/khung) — Cậu Cả tự xoá sau khi đã tải clip lên;
  mp4 sai cỡ khung chuyển vào _log\ (đuôi .sai-co.mp4).
- Đường dẫn (sửa ở đầu file .bat nếu khác): GODOT, PROJ (mã godot-dao ĐÚNG commit ghim), DATA (canh\\ meta\\ prep_<cảnh>\\), RA, FFMPEG.
--bo-file: ghi thêm danh sách cảnh (dấu phẩy) để đưa vào "bo" của file việc GitHub — trạm khỏi vẽ trùng.
"""
import argparse, json, os

ap = argparse.ArgumentParser()
ap.add_argument("chia")
ap.add_argument("--may", default="laptop")
ap.add_argument("--out", required=True, help="tên out của file việc (Release godot-<out>)")
ap.add_argument("--ra", required=True, help="tiền tố file ra (không đuôi)")
ap.add_argument("--res", default="1920x1080")
ap.add_argument("--crf", type=int, default=17)
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--godot", default=r"D:\pixel\phan-mem\godot-4.8\Godot_v4.8-stable_win64_console.exe")
ap.add_argument("--proj", default=r"D:\pixel\godot-may\g")
ap.add_argument("--data", default=r"D:\pixel\godot-may\du-lieu")
ap.add_argument("--goc-ra", default=r"D:\pixel\godot-may\ra")
a = ap.parse_args()

C = json.load(open(a.chia))
units = C["may"][a.may] if a.may in C.get("may", {}) else [u for p in C["parts"] for u in p]
units = sorted(units, key=lambda u: (u["s"], u["k0"]))
scenes = sorted({u["s"] for u in units})
nk = sum(u["n"] for u in units)
nc = sum(len(u["clips"]) for u in units)
W, H = a.res.split("x")

L = [
    "@echo off",
    "setlocal enabledelayedexpansion",
    f"rem Render Godot lượt 1 — phần của máy '{a.may}': {len(units)} đơn vị, {nc} clip, {nk} khung, {len(scenes)} cảnh.",
    "rem Chạy lại được: clip đã có .mp4 + .json thì bỏ. Ra: %RA%  (tải lên Release godot-" + a.out + " khi có mạng).",
    "chcp 65001 > nul",
    f'set "GODOT={a.godot}"',
    f'set "PROJ={a.proj}"',
    f'set "DATA={a.data}"',
    f'set "RA={a.goc_ra}\\{a.out}"',
    'set "FFMPEG=ffmpeg"',
    'if not exist "%RA%\\_log" mkdir "%RA%\\_log"',
    'if not exist "%GODOT%" (echo Khong thay Godot: %GODOT% & pause & exit /b 1)',
    'if not exist "%PROJ%\\project.godot" (echo Khong thay du an Godot: %PROJ% & pause & exit /b 1)',
    'if not exist "%DATA%\\canh" (echo Khong thay du lieu canh: %DATA%\\canh & pause & exit /b 1)',
    'where %FFMPEG% > nul 2> nul || (echo Khong thay ffmpeg & pause & exit /b 1)',
    'echo Ma Godot: & type "%PROJ%\\.sha" 2> nul',
    'if not exist "%PROJ%\\.godot" (echo Nhap du an lan dau... & "%GODOT%" --headless --path "%PROJ%" --import > "%RA%\\_log\\_import.txt" 2>&1)',
    'echo [%date% %time%] bat dau >> "%RA%\\_log\\_tien-do.txt"',
    'set /a XONG=0, LOI=0',
]
for i, u in enumerate(units):
    cl = " ".join(f"{c['file']}:{c['f0'] - u['k0']}:{c['frames']}" for c in u["clips"])
    L.append(f'call :don {i + 1} {u["s"]} {u["k0"]} {u["n"]} "{cl}"')
L += [
    f'echo XONG: %XONG% don vi moi, %LOI% don vi loi (tong {len(units)}). Xem %RA%\\_log\\_tien-do.txt',
    'echo [%date% %time%] het: %XONG% moi, %LOI% loi >> "%RA%\\_log\\_tien-do.txt"',
    "pause",
    "exit /b 0",
    "",
    ":don",
    'set "I=%~1" & set "S=%~2" & set "K0=%~3" & set "N=%~4" & set "CL=%~5"',
    "set MISS=0",
    'for %%c in (%CL%) do for /f "tokens=1 delims=:" %%a in ("%%c") do (if not exist "%RA%\\%%a.mp4" set MISS=1) & (if not exist "%RA%\\%%a.json" set MISS=1)',
    f'if "%MISS%"=="0" (echo = %I%/{len(units)} %S% k%K0% da co & exit /b 0)',
    'set "W=%RA%\\_khung\\%S%_k%K0%"',
    'if exist "%W%" move "%W%" "%W%_cu_%RANDOM%" > nul',
    'mkdir "%W%"',
    f'echo [%time%] %I%/{len(units)} %S% k%K0% : %N% khung',
    'set T0=%time%',
    f'"%GODOT%" --path "%PROJ%" --rendering-driver vulkan --resolution {a.res} --position 0,0 -- --out="%W%\\f_%%04d.png" --canh="%DATA%\\canh\\%S%" --prep="%DATA%\\prep_%S%" --frames=%N% --khung0=%K0% > "%RA%\\_log\\%S%_k%K0%.txt" 2>&1',
    'set NF=0',
    'for /f %%n in (\'dir /b "%W%\\f_*.png" 2^>nul ^| find /c /v ""\') do set NF=%%n',
    'if not "%NF%"=="%N%" (echo   LOI: %NF%/%N% khung - xem _log\\%S%_k%K0%.txt & echo [%time%] LOI %S% k%K0% %NF%/%N% >> "%RA%\\_log\\_tien-do.txt" & set /a LOI+=1 & exit /b 1)',
    'for %%c in (%CL%) do for /f "tokens=1-3 delims=:" %%a in ("%%c") do (',
    f'  "%FFMPEG%" -v error -y -framerate {a.fps} -start_number %%b -i "%W%\\f_%%04d.png" -frames:v %%c -c:v libx264 -preset medium -crf {a.crf} -pix_fmt yuv420p -movflags +faststart "%RA%\\%%a.mp4"',
    '  copy /y "%DATA%\\meta\\%%a.json" "%RA%\\%%a.json" > nul',
    ')',
    'for %%c in (%CL%) do for /f "tokens=1 delims=:" %%a in ("%%c") do (',
    '  for /f %%r in (\'ffprobe -v error -select_streams v:0 -show_entries stream^=width^,height -of csv^=p^=0 "%RA%\\%%a.mp4"\') do (',
    f'    if not "%%r"=="{W},{H}" (echo   LOI: %%a.mp4 co %%r, can {W},{H} - cua so Godot bi thu nho? & move /y "%RA%\\%%a.mp4" "%RA%\\_log\\%%a.sai-co.mp4" > nul & set /a LOI+=1)',
    '  )',
    ')',
    'echo [%T0% - %time%] %S% k%K0% %N% khung >> "%RA%\\_log\\_tien-do.txt"',
    "set /a XONG+=1",
    "exit /b 0",
]
open(a.ra + ".bat", "w", newline="\r\n", encoding="utf-8").write("\n".join(L) + "\n")
with open(a.ra + "-clip.txt", "w") as f:
    f.write(f"# máy {a.may} · out {a.out} · {len(units)} đơn vị · {nc} clip · {nk} khung · cảnh: {','.join(scenes)}\n")
    f.write("# đơn vị\tcảnh\tkhung0\tsố khung\tclip (file:offset:khung)\n")
    for u in units:
        f.write(f"{u['u']}\t{u['s']}\t{u['k0']}\t{u['n']}\t" + " ".join(f"{c['file']}:{c['f0'] - u['k0']}:{c['frames']}" for c in u["clips"]) + "\n")
print(f"{a.ra}.bat: {len(units)} đơn vị · {nc} clip · {nk} khung · {len(scenes)} cảnh")
print("bo=" + ",".join(scenes))
