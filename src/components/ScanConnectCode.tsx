import { QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const CAMERA_DENIED =
  "Beacon needs the camera to scan the code. Allow it in your phone's settings, or enter the address and key instead.";
const SCAN_FAILED =
  "The code couldn't be scanned. Try again, or enter the address and key instead.";

/** On `<html>` while the camera shows through the page (see index.css) */
const SCANNING_CLASS = "scanning";

const cancelScan = async () => {
  const { cancel } = await import("@tauri-apps/plugin-barcode-scanner");
  await cancel().catch(() => undefined);
};

interface Props {
  disabled: boolean;
  onScan: (content: string) => void;
  onError: (message: string) => void;
}

/** Scan the code `beacon connect` shows, with the phone's camera */
function ScanConnectCode({ disabled, onScan, onError }: Props) {
  const [scanning, setScanning] = useState(false);
  // Set when the user stops the scan, whose rejection is then not an error
  const stopped = useRef(false);
  const active = useRef(false);

  const stop = () => {
    stopped.current = true;
    void cancelScan();
  };

  // Leave the camera off when the page closes mid-scan
  useEffect(
    () => () => {
      stopped.current = true;
      if (active.current) void cancelScan();
      document.documentElement.classList.remove(SCANNING_CLASS);
    },
    [],
  );

  const start = async () => {
    if (active.current) return;
    active.current = true;
    stopped.current = false;
    try {
      const { checkPermissions, Format, requestPermissions, scan } =
        await import("@tauri-apps/plugin-barcode-scanner");

      let permission = await checkPermissions();
      if (permission !== "granted") permission = await requestPermissions();
      if (stopped.current) return;
      if (permission !== "granted") {
        onError(CAMERA_DENIED);
        return;
      }

      setScanning(true);
      document.documentElement.classList.add(SCANNING_CLASS);
      const { content } = await scan({
        windowed: true,
        formats: [Format.QRCode],
      });
      if (!stopped.current) onScan(content);
    } catch {
      if (!stopped.current) onError(SCAN_FAILED);
    } finally {
      active.current = false;
      document.documentElement.classList.remove(SCANNING_CLASS);
      setScanning(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={disabled || scanning}
        className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 disabled:opacity-50"
      >
        <QrCode className="h-5 w-5" aria-hidden />
        Scan QR code
      </button>
      <p className="mt-2 mb-6 text-center text-muted-foreground text-sm">
        Run <code>beacon connect</code> on the gateway's computer to show it
      </p>

      {scanning &&
        createPortal(
          <div
            data-scan-overlay
            className="fixed inset-0 z-50 flex flex-col items-center justify-between px-6"
            style={{
              paddingTop: "calc(var(--safe-top, 0px) + 3rem)",
              paddingBottom: "calc(var(--safe-bottom, 0px) + 3rem)",
            }}
          >
            <p className="rounded-full bg-black/70 px-4 py-2 font-medium text-sm text-white">
              Point the camera at the QR code
            </p>
            <div
              className="size-64 rounded-3xl border-4 border-white/80"
              aria-hidden
            />
            <button
              type="button"
              onClick={stop}
              className="min-w-40 rounded-xl bg-black/70 px-4 py-3 font-medium text-white"
            >
              Cancel
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

export default ScanConnectCode;
