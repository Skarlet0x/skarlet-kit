---
name: systems-programming
description: 'Hardware and OS interfaces. Use for serial, USB, device drivers, syscalls, ioctls, memory-mapped I/O, DMA, interrupts, real-time timing, dropped data, or low-latency work.'
---

# Systems Programming

Language-level safety is `native-code-standards`; compile speed is `build-performance`.

1. Stay in userspace as long as possible: a kernel bug takes down the machine.
2. A device is untrusted input: length-check and validate every byte like network input.
3. Syscalls fail partially: most bugs here are an unhandled return value.

## Userspace first
In order: a userspace library (`libusb`, `hidapi`, `libserialport`, `pyserial`, vendor SDK); an existing kernel interface (Linux `/dev`, `sysfs`, `libgpiod`, industrial-I/O, `spidev`, `i2c-dev`; Windows WinUSB with `SetupAPI`/`CfgMgr32` and `DeviceIoControl`); a kernel module only for hard interrupt latency, unexposed DMA or an existing subsystem. In a module, check `copy_from_user`, and never sleep or allocate with `GFP_KERNEL` in interrupt context.

## Syscall discipline
- Check every return value, `close` included. `read` and `write` return short: loop until complete or a real error.
- `EINTR` means retry. `EAGAIN`/`EWOULDBLOCK` means "nothing right now". Readiness vs completion I/O and buffer lifetimes: `concurrency` → `references/async-and-cancellation.md`.
- Capture `errno` immediately; the next library call clobbers it.
- Close descriptors on every path (`EMFILE`); open with `O_CLOEXEC`, so children do not inherit them.

## Serial, USB and instruments
- Serial is a byte stream with no framing: one `read` is not one message. Implement framing (length prefix, delimiter or fixed size) and buffer across reads.
- Configure baud, data bits, parity, stop bits and flow control, then set raw mode: the default Linux line discipline translates and echoes bytes and mangles binary data.
- Every operation gets a timeout (`VMIN`/`VTIME` on serial); without one, an unplugged cable hangs the application.
- USB: respect the endpoint's max packet size, handle short transfers, and pick the type: bulk for throughput, interrupt for small low-latency messages, isochronous where loss beats delay.
- Handle hot-plug: detect, clean up, re-enumerate. Identify devices by serial number, not path or enumeration order, which change.
- Permissions are the usual "works as root, fails as user": a `udev` rule on Linux, not root or `chmod 666`; the WinUSB INF or vendor driver on Windows.

## Memory-mapped I/O and DMA
- MMIO registers need `volatile` or an explicit accessor, but `volatile` is neither atomic nor a memory barrier: use real barriers for ordering against DMA.
- DMA buffers are aligned, physically contiguous where required, and coherent or explicitly synchronized before and after each transfer; a missing cache flush is rare corruption.

## Data layout across the boundary
- Define the wire format explicitly: field order, fixed-width types, endianness, alignment. Convert at the boundary; no struct memcpy.
- `static_assert` size and offsets of any struct that mirrors hardware, so a padding change fails the build rather than the device.

## Real-time and latency
Real-time means a bounded worst case, so measure the maximum, not the average.
- Nothing unbounded on the hot path: no allocation, disk logging, page faults, or lock a lower-priority thread can hold. Preallocate, and `mlockall`.
- Priority inversion: use priority-inheritance mutexes, or share no locks across priorities.
- Hand samples from acquisition to processing through a single-producer/single-consumer lock-free ring buffer.
- For hard deadlines, pin threads to isolated cores and consider `PREEMPT_RT`. Garbage-collected and interpreted languages cannot meet them: acquire in C/C++/Rust, analyze anywhere.
- Interrupts for low duty cycle, polling for high-rate streams.

## Losing data
Dropped samples are usually the consumer's fault.
- Size buffers for the worst burst, not the average rate. Read and report the overruns the kernel and driver already count.
- No parsing, plotting, file I/O or UI work on the acquisition thread.
- Apply backpressure or drop deliberately with a counter; an unbounded queue turns data loss into a memory leak.

## Testing without hardware
- Put the device behind a narrow interface with a fake; use loopback or a paired pty for protocol tests; record real traffic and replay it.
- Test the failure paths: disconnect mid-transfer, timeout, short read, garbage bytes, a device that never responds.
- Keep a few hardware-in-the-loop tests, skipped when the device is absent.

## Portability
Keep platform differences behind one thin layer, with no `#ifdef` in application code. Test on every OS you claim, and document the firmware and driver versions validated.

## Review output
Lost or corrupted data first, then waits with no timeout, permissions and hot-plug, latency with a measured maximum.
