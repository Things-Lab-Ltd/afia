"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";

// The browser's built-in detector (Chrome on Android). Not in TypeScript's DOM types yet.
type Detected = { rawValue: string };
type Detector = { detect: (source: HTMLVideoElement) => Promise<Detected[]> };
type DetectorClass = {
  new (opts?: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
};
const WANTED = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

const detectorClass = () => (typeof window !== "undefined" ? (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector : undefined);

// Camera scan where the phone supports it; a box to type into always (USB/Bluetooth scanners type
// the code and press Enter, so they work here too).
export default function BarcodeScanner({ open, onClose, onScan, title = "Scan barcode" }: { open: boolean; onClose: () => void; onScan: (code: string) => void; title?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  // The latest callback, so a parent re-render doesn't restart the camera.
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  });

  useEffect(() => {
    if (!open) return;
    const Klass = detectorClass();
    if (!Klass || !navigator.mediaDevices?.getUserMedia) {
      // Shown after the sheet opens; nothing to start.
      const t = setTimeout(() => setProblem("This phone can’t scan with the camera here. Type the number under the bars, or use a scanner."), 0);
      return () => clearTimeout(t);
    }
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    (async () => {
      try {
        const supported = (await Klass.getSupportedFormats?.()) ?? WANTED;
        const detector = new Klass({ formats: WANTED.filter((f) => supported.includes(f)) });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setCameraOn(true);
        let busy = false;
        timer = setInterval(async () => {
          if (busy || !video.current || video.current.readyState < 2) return;
          busy = true;
          try {
            const [hit] = await detector.detect(video.current);
            if (hit?.rawValue && !stopped) {
              stopped = true;
              navigator.vibrate?.(60);
              onScanRef.current(hit.rawValue.trim());
            }
          } catch {
            // a frame the detector couldn't read; try the next
          } finally {
            busy = false;
          }
        }, 250);
      } catch {
        setProblem("Couldn’t open the camera. Allow camera access, or type the number.");
      }
    })();
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      setCameraOn(false);
      setProblem(null);
    };
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = typed.trim();
    if (!code) return;
    setTyped("");
    onScan(code);
  };

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="relative overflow-hidden rounded-2xl bg-stone-900" style={{ aspectRatio: "4 / 3" }}>
        <video ref={video} className="h-full w-full object-cover" playsInline muted />
        {cameraOn && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.8)]" />}
        {!cameraOn && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-stone-300">{problem ?? "Starting camera…"}</p>}
      </div>
      <form onSubmit={submit} className="mt-4 flex gap-2">
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type the barcode number" inputMode="text" autoComplete="off" aria-label="Barcode number" />
        <Button type="submit" variant="secondary" disabled={!typed.trim()}>
          Use
        </Button>
      </form>
    </Sheet>
  );
}
