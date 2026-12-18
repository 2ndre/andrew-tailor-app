import { useEffect, useRef } from "react";
import {
  registerBarcodeConsumer,
  autoReconnectHardwareScanners,
  BarcodeConsumerOptions,
} from "../services/barcodeHardwareService";

/**
 * Custom Hook: useBarcodeScanner
 *
 * موحد لكافة أجهزة قراءة الباركود (USB HID، بلوتوث HID، COM/Serial، WebHID)
 * مع تطبيع الأرقام العربية/الإنجليزية، معالجة البادئة واللاحقة، ومنع التعارض بين النوافذ.
 */
export const useBarcodeScanner = (
  onScan: (code: string) => void,
  isActive: boolean = true,
  options?: BarcodeConsumerOptions,
) => {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const priority = options?.priority ?? 20;
  const allowInsideInput = options?.allowInsideInput ?? false;

  useEffect(() => {
    if (!isActive) return;

    void autoReconnectHardwareScanners();

    return registerBarcodeConsumer(
      (code) => onScanRef.current(code),
      { priority, allowInsideInput },
    );
  }, [isActive, priority, allowInsideInput]);
};
