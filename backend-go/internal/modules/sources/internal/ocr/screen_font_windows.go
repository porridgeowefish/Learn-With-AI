//go:build windows

package ocr

import (
	"context"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Render only a fixed, local alphabet. The memory DC is never attached to a
// display or a window. No filenames, font data or strings from the attachment
// are passed to GDI. A system without ClearType falls back to Windows OCR.
const screenColumns = 64

type bitmapHeader struct {
	Size                     uint32
	Width, Height            int32
	Planes, Bits             uint16
	Compression, ImageSize   uint32
	XResolution, YResolution int32
	Used, Important          uint32
}

func screenSheet(ctx context.Context, size int, glyphs []uint16) ([]byte, int) {
	if size < 9 || size > 20 || len(glyphs) == 0 || len(glyphs) > 4096 || ctx.Err() != nil {
		return nil, 0
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	gdi := windows.NewLazySystemDLL("gdi32.dll")
	dc, _, _ := gdi.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return nil, 0
	}
	defer gdi.NewProc("DeleteDC").Call(dc)
	face, _ := windows.UTF16PtrFromString("Microsoft YaHei")
	// FW_NORMAL, GB2312_CHARSET, CLEARTYPE_QUALITY.
	font, _, _ := gdi.NewProc("CreateFontW").Call(uintptr(-size), 0, 0, 0, 400, 0, 0, 0, 134, 0, 0, 5, 0, uintptr(unsafe.Pointer(face)))
	if font == 0 {
		return nil, 0
	}
	remove := gdi.NewProc("DeleteObject")
	defer remove.Call(font)
	selectObject := gdi.NewProc("SelectObject")
	old, _, _ := selectObject.Call(dc, font)
	if old == 0 {
		return nil, 0
	}
	defer selectObject.Call(dc, old)

	step := size + 6
	w, h := screenColumns*step+6, ((len(glyphs)+screenColumns-1)/screenColumns)*2*size
	// Top-down 32-bit BI_RGB. Leave three pixels of padding on either side
	// of each glyph so that its edges don't blend into adjacent letters.
	header := bitmapHeader{Size: 40, Width: int32(w), Height: -int32(h), Planes: 1, Bits: 32}
	var bits uintptr
	bitmap, _, _ := gdi.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&header)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 {
		return nil, 0
	}
	defer remove.Call(bitmap)
	previous, _, _ := selectObject.Call(dc, bitmap)
	if previous == 0 {
		return nil, 0
	}
	defer func() {
		if previous != 0 {
			selectObject.Call(dc, previous)
		}
	}()
	if ok, _, _ := gdi.NewProc("PatBlt").Call(dc, 0, 0, uintptr(w), uintptr(h), 0x00ff0062); ok == 0 {
		return nil, 0
	}
	var advances [screenColumns]int32
	for i := range advances {
		advances[i] = int32(step)
	}
	write := gdi.NewProc("ExtTextOutW")
	for i := 0; i < len(glyphs); i += screenColumns {
		if ctx.Err() != nil {
			return nil, 0
		}
		ok, _, _ := write.Call(dc, 3, uintptr(i/screenColumns*size*2), 0, 0, uintptr(unsafe.Pointer(&glyphs[i])), uintptr(min(screenColumns, len(glyphs)-i)), uintptr(unsafe.Pointer(&advances[0])))
		if ok == 0 {
			return nil, 0
		}
	}
	if ok, _, _ := selectObject.Call(dc, previous); ok == 0 {
		return nil, 0
	}
	previous = 0
	raw := make([]byte, w*h*4)
	rows, _, _ := gdi.NewProc("GetDIBits").Call(dc, bitmap, 0, uintptr(h), uintptr(unsafe.Pointer(&raw[0])), uintptr(unsafe.Pointer(&header)), 0)
	if int(rows) != h {
		return nil, 0
	}
	return raw, w
}
