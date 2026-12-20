---
name: systems-programming
description: Talking to hardware and the operating system — device I/O, serial and USB, syscalls, drivers, memory-mapped I/O, real-time constraints and low-latency work. Use when interfacing with a device, sensor, instrument or peripheral, writing or reviewing driver or kernel-adjacent code, handling syscalls or ioctls, debugging dropped data or timing jitter, or when the user mentions libusb, serial ports, DMA, interrupts, or real-time behaviour.
---

# Systems Programming

Language-level safety is `native-code-standards`; compile speed is `build-performance`. This is the boundary between your process and everything below it.

Three rules govern the whole area:

1. **Stay in userspace as long as you possibly can.** A kernel bug takes down the machine; a userspace bug takes down your process.
2. **A device is untrusted input.** Firmware is buggy, cables are noisy, and a malicious device is a real threat model. Every byte that arrives gets length-checked and validated exactly like network input.
3. **Syscalls fail partially.** Almost every bug in this area is an unchecked or partially-handled return value.

## Userspace first

Reach for a kernel driver only when you genuinely cannot do it from userspace. In descending order of preference:

- **A userspace library**: `libusb`, `hidapi`, `libserialport`, `pyserial`, a vendor SDK.
- **An existing kernel interface**: on Linux, `/dev` nodes, `sysfs`, `libgpiod`, the industrial-I/O subsystem, `spidev`, `i2c-dev`. On Windows, WinUSB with `SetupAPI`/`CfgMgr32` and `DeviceIoControl`.
- **A kernel module** only for hard interrupt latency, DMA the hardware cannot expose otherwise, or fitting into an existing kernel subsystem.

If you write a module: match the kernel's coding style, never trust userspace pointers (`copy_from_user`, checked), understand which context you are in (interrupt context cannot sleep or allocate with `GFP_KERNEL`), and expect the internal API to change between versions — out-of-tree modules are a maintenance commitment, not a one-off.

## Syscall discipline

The mistakes here are mechanical and repetitive, which makes them easy to check for:

- **Check every return value.** `read`, `write`, `ioctl`, `open`, `close` — all of them.
- **`read` and `write` return short.** A 512-byte `write` may write 100 bytes. Loop until complete or the error is real. Assuming a full transfer is the most common bug in this whole category.
- **`EINTR` means retry**, not fail. Any blocking call can be interrupted by a signal.
- `EAGAIN`/`EWOULDBLOCK` on a non-blocking fd means "nothing right now", not an error. Readiness vs completion I/O (epoll, io_uring, IOCP), buffer lifetimes and files: `concurrency` → `references/async-and-cancellation.md`.
- Capture `errno` immediately — the next library call will clobber it.
- Close every descriptor on every path; leaks end as `EMFILE` in a long-running process. RAII or `finally`.
- `O_CLOEXEC` when opening, so descriptors do not leak into child processes.

## Serial, USB and instruments

- **Serial is a byte stream with no framing.** One `read` is not one message. Implement framing explicitly — length prefix, delimiter, or fixed size — and buffer across reads. "It works on my desk" means your messages happened to arrive whole.
- Configure the port completely: baud, data bits, parity, stop bits, and **flow control**. Then put it in raw mode — the default line discipline on Linux will translate and echo bytes and mangle binary data.
- **Set `VMIN`/`VTIME` or an explicit timeout.** A read with no timeout hangs your application on an unplugged cable, forever.
- USB: respect the endpoint's max packet size, use the right transfer type (bulk for throughput, interrupt for low-latency small messages, isochronous for streams that prefer loss over delay), and handle short transfers.
- Every operation gets a timeout. Hardware stops responding, and a program that hangs waiting for a device is indistinguishable from a crash — see `desktop-app` on not blocking the UI thread.
- **Handle hot-plug and reconnection.** Devices are unplugged mid-operation. Detect, clean up, and re-enumerate rather than wedging.
- Do not identify devices by enumeration order or path — they change. Use serial number or a stable identifier.

### Permissions
The most common "works as root, fails as user" cause:
- Linux: a `udev` rule granting the right group, rather than instructing users to run as root or `chmod 666` a device node.
- Windows: correct driver installation (WinUSB via an INF, or a vendor driver) before the device is openable.
- Document this in the README. It will be the first support question.

## Memory-mapped I/O and DMA

- MMIO registers need `volatile` (or an explicit accessor) so the compiler does not cache or reorder accesses. **`volatile` is not atomic and is not a memory barrier** — use real barriers for ordering against DMA.
- DMA buffers must be correctly aligned, physically contiguous where required, and either coherent or explicitly synchronized before and after a transfer. A missing cache flush is a data-corruption bug that reproduces once a week.
- Never assume the CPU's view and the device's view are the same without synchronization.
- Unmap and free deterministically; leaks here are system-wide, not process-local.

## Data layout across the boundary

- **Define the wire format explicitly**: field order, width, endianness, alignment. Never memcpy a struct and hope.
- Convert endianness at the boundary with explicit helpers. "Both sides are little-endian" is a constraint you will one day break.
- Do not rely on compiler struct packing to match a hardware layout; `static_assert` the size and offsets so a padding change fails the build rather than the device.
- Use fixed-width types (`uint32_t`), never `int` or `long`, whose size varies.

## Real-time and latency

"Real-time" means bounded worst case, not fast average. A system that is fast 99.9% of the time and occasionally takes 50ms is not real-time.

- **Measure the distribution, especially the maximum.** An average latency figure tells you nothing about whether you meet a deadline.
- Remove every source of unbounded delay from the hot path: **no allocation, no logging to disk, no lock that a lower-priority thread can hold, no page faults.** Preallocate everything, and `mlockall` to keep it resident.
- Priority inversion is the classic failure — use priority inheritance mutexes, or avoid sharing locks across priorities.
- A lock-free ring buffer is the standard structure for handing samples from an acquisition thread to a processing thread. Single-producer/single-consumer is simple and correct; anything beyond that needs real care.
- Pin threads to cores and isolate those cores for genuinely hard requirements. Consider `PREEMPT_RT` if the deadline is tight.
- Interrupt versus polling: interrupts for low duty cycle, polling for high-rate streams where interrupt overhead dominates. Measure rather than assume.
- **Garbage-collected and interpreted languages cannot meet hard deadlines.** Acquire in C/C++/Rust, analyze wherever you like.

## Losing data

Dropped samples are the characteristic bug, and they are usually the *consumer's* fault:

- Size buffers for worst-case burst, not average rate.
- Check for and report overruns explicitly — the kernel and most drivers tell you, and almost nobody reads it. Silent loss is far worse than a loud error.
- Never do slow work (parsing, plotting, file I/O, UI updates) on the acquisition thread. Hand off through a queue.
- Apply backpressure or drop deliberately, with a counter. An unbounded queue turns data loss into a memory leak, which is not an improvement.

## Testing without hardware

This is what makes the code maintainable, and it is the part most often skipped:

- **Put the device behind a narrow interface** and write a fake. Most logic is then testable with no hardware present.
- Use loopback (a serial null modem or a paired pty) for protocol-level tests.
- Record real device traffic and replay it — invaluable for a bug that only appears with the real instrument.
- Test the failure paths explicitly: disconnect mid-transfer, timeout, short read, garbage bytes, a device that never responds. These *are* the production behaviours.
- Keep a hardware-in-the-loop test for the few things a fake cannot cover, and mark it so it is skipped when the device is absent.

## Portability

- Abstract the platform behind one thin layer; keep `#ifdef` out of application code.
- Paths, permissions, device naming and enumeration differ everywhere. Test on every OS you claim.
- Document exactly which firmware and driver versions you have validated. "It works" is version-specific in this domain.

## Review output

Lead with anything that **loses or corrupts data** — unchecked short reads, missing overrun handling, absent DMA synchronization — then unbounded waits with no timeout, then permission and hot-plug handling, then latency. Every timing claim carries a measured maximum, not an average.
