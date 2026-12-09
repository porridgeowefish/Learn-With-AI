import ctypes
import io
import json
import os
import sys
from ctypes import wintypes


def simplified_chinese(text):
    lcmap_simplified_chinese = 0x02000000
    convert = ctypes.WinDLL("kernel32", use_last_error=True).LCMapStringEx
    convert.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.LPCWSTR, ctypes.c_int,
        wintypes.LPWSTR, ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, wintypes.LPARAM,
    ]
    convert.restype = ctypes.c_int
    size = convert("zh-CN", lcmap_simplified_chinese, text, -1, None, 0, None, None, 0)
    if not size:
        raise ctypes.WinError(ctypes.get_last_error())
    output = ctypes.create_unicode_buffer(size)
    if not convert("zh-CN", lcmap_simplified_chinese, text, -1, output, size, None, None, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return output.value


def main():
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    from faster_whisper import WhisperModel

    model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=6, local_files_only=True)
    if sys.argv[2] == "--check":
        return
    wave = io.BytesIO(sys.stdin.buffer.read())
    language = {"zh-CN": "zh", "en-US": "en"}.get(sys.argv[2])
    segments, info = model.transcribe(wave, language=language, beam_size=1, temperature=0)
    transcript = "".join(segment.text for segment in segments).strip()
    json.dump(simplified_chinese(transcript) if transcript and info.language == "zh" and sys.platform == "win32" else transcript, sys.stdout)


if __name__ == "__main__":
    main()
