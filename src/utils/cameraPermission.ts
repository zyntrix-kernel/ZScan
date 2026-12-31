export type CameraPermissionState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'blocked-iframe'
  | 'insecure-context'
  | 'unsupported';

export interface CameraDiagnosis {
  code:
    | 'denied'
    | 'not-found'
    | 'busy'
    | 'blocked-iframe'
    | 'insecure-context'
    | 'unsupported'
    | 'unknown';
  title: string;
  message: string;
  canRetry: boolean;
}

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function getCameraPermissionState(): Promise<CameraPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';
  if (!window.isSecureContext) return 'insecure-context';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return isEmbeddedIframe() ? 'blocked-iframe' : 'unsupported';
  }

  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        if (status.state === 'denied' && isEmbeddedIframe()) {
          return 'blocked-iframe';
        }
        return status.state;
      }
    }
  } catch {
    // Safari / older Android WebViews throw on permissions.query('camera')
  }

  return 'prompt';
}

export function diagnoseCameraError(err: unknown): CameraDiagnosis {
  const embedded = isEmbeddedIframe();
  const insecure = typeof window !== 'undefined' && !window.isSecureContext;
  const domErr = err as { name?: string; message?: string } | null;
  const name = domErr?.name ?? '';
  const msg = (domErr?.message ?? '').toLowerCase();

  if (insecure) {
    return {
      code: 'insecure-context',
      title: 'HTTPS required for live camera',
      message:
        'Browsers only ask for camera permission on HTTPS sites. Use the device camera button below or open the HTTPS app link.',
      canRetry: false,
    };
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    if (embedded || msg.includes('permissions policy') || msg.includes('feature policy')) {
      return {
        code: 'blocked-iframe',
        title: 'Live camera blocked in preview window',
        message:
          'This embedded preview blocks camera prompts. Open ZScan directly in Chrome/Safari for live scanning, or tap Device Camera below.',
        canRetry: true,
      };
    }
    return {
      code: 'denied',
      title: 'Camera permission is blocked',
      message:
        'Open your browser address bar lock icon (or tablet Settings → Apps → Browser → Permissions → Camera), allow Camera, then tap Retry.',
      canRetry: true,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'not-found',
      title: 'No camera detected',
      message: 'Connect a camera, use your device camera app, or import photos from your gallery.',
      canRetry: true,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return {
      code: 'busy',
      title: 'Camera is busy or unavailable',
      message:
        'Close any other app using the camera and tap Retry, or use your device camera button below.',
      canRetry: true,
    };
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return {
      code: embedded ? 'blocked-iframe' : 'unsupported',
      title: embedded ? 'Live camera blocked in preview' : 'Live camera unavailable',
      message:
        'Use the Device Camera button below to take a picture directly, or upload photos from your gallery.',
      canRetry: false,
    };
  }

  return {
    code: 'unknown',
    title: 'Could not start live camera',
    message:
      'Tap Retry to request camera permission again, or use the Device Camera button below to capture directly.',
    canRetry: true,
  };
}

/**
 * Requests a live camera stream with progressive constraint fallbacks so Android
 * tablets and iPads with non-1080p rear cameras never fail with OverconstrainedError.
 */
export async function requestCameraStreamWithFallback(
  facingMode: 'environment' | 'user'
): Promise<MediaStream> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new DOMException('Camera requires HTTPS', 'SecurityError');
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new DOMException('getUserMedia unavailable', 'NotSupportedError');
  }

  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    },
    {
      video: { facingMode: { ideal: facingMode } },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];

  let lastErr: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const name = (err as { name?: string })?.name;
      // Do not keep retrying if the user explicitly denied or frame blocked access
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError'
      ) {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('Unable to access camera');
}

/** Actively triggers the browser/OS camera permission prompt from Settings and immediately releases the camera. */
export async function probeCameraPermission(): Promise<
  { ok: true } | { ok: false; diagnosis: CameraDiagnosis }
> {
  try {
    const stream = await requestCameraStreamWithFallback('environment');
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true };
  } catch (err) {
    return { ok: false, diagnosis: diagnoseCameraError(err) };
  }
}
