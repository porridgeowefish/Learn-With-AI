package desktop

import (
	"errors"
	"unsafe"
)

// WINDOWPLACEMENT uses workspace coordinates. Monitor bounds use screen coordinates.
type studyPlacement struct {
	Length, Flags, Show    uint32
	MinX, MinY, MaxX, MaxY int32
	Normal                 nativeRect
}
type studyWindow struct {
	hwnd      uintptr
	placement studyPlacement
	style     uintptr
}

func (w *studyWindow) set(active bool) error {
	const styleIndex = ^uintptr(15) // GWL_STYLE
	const frameChanged = 0x20
	const noActivate = 0x10
	const overlappedWindow = 0x00cf0000
	if active == (w.style != 0) {
		return nil
	}
	pos := user32.NewProc("SetWindowPos")
	setStyle := user32.NewProc("SetWindowLongW")
	if !active {
		style, _, _ := setStyle.Call(w.hwnd, styleIndex, w.style)
		restored, _, _ := user32.NewProc("SetWindowPlacement").Call(w.hwnd, uintptr(unsafe.Pointer(&w.placement)))
		ok, _, _ := pos.Call(w.hwnd, ^uintptr(1), 0, 0, 0, 0, frameChanged|noActivate|3) // HWND_NOTOPMOST, keep size and position
		if style == 0 || restored == 0 || ok == 0 {
			return errors.New("cannot restore study window")
		}
		w.style = 0
		return nil
	}
	monitor, _, _ := user32.NewProc("MonitorFromWindow").Call(w.hwnd, 2)
	var info struct {
		Size         uint32
		Bounds, Work nativeRect
		Flags        uint32
	}
	info.Size = uint32(unsafe.Sizeof(info))
	valid, _, _ := user32.NewProc("GetMonitorInfoW").Call(monitor, uintptr(unsafe.Pointer(&info)))
	w.placement = studyPlacement{Length: uint32(unsafe.Sizeof(w.placement))}
	saved, _, _ := user32.NewProc("GetWindowPlacement").Call(w.hwnd, uintptr(unsafe.Pointer(&w.placement)))
	if valid == 0 || saved == 0 {
		return errors.New("cannot measure study monitor")
	}
	if w.placement.Show == 3 {
		user32.NewProc("ShowWindow").Call(w.hwnd, 9)
	}
	style, _, _ := user32.NewProc("GetWindowLongW").Call(w.hwnd, styleIndex)
	old, _, _ := setStyle.Call(w.hwnd, styleIndex, style&^overlappedWindow)
	if old == 0 {
		user32.NewProc("SetWindowPlacement").Call(w.hwnd, uintptr(unsafe.Pointer(&w.placement)))
		return errors.New("cannot hide study window frame")
	}
	w.style = old
	b := info.Bounds
	ok, _, _ := pos.Call(w.hwnd, 0, uintptr(b.Left), uintptr(b.Top), uintptr(b.Right-b.Left), uintptr(b.Bottom-b.Top), frameChanged|noActivate|4) // SWP_NOZORDER
	if ok != 0 {
		ok, _, _ = pos.Call(w.hwnd, ^uintptr(0), 0, 0, 0, 0, noActivate|3) // HWND_TOPMOST, keep size and position
	}
	if ok == 0 {
		return errors.Join(errors.New("cannot cover study monitor"), w.set(false))
	}
	return nil
}
