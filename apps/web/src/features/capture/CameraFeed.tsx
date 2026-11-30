import React, { useState, useRef, useEffect } from 'react';
import { Camera, RefreshCw, CheckCircle2, AlertCircle, Sun, UserCheck, ShieldAlert } from 'lucide-react';
import { PoseGuideOverlay } from './PoseGuideOverlay';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useI18n } from '@/i18n';
import type { PoseFeedback } from '@/types';

interface CameraFeedProps {
  onCaptureCompleted?: (frontImage: string, sideImage: string) => void;
}

export const CameraFeed: React.FC<CameraFeedProps> = ({ onCaptureCompleted }) => {
  const { t } = useI18n();
  const [activeView, setActiveView] = useState<'front' | 'side'>('front');
  const [cameraActive, setCameraActive] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [frontCaptured, setFrontCaptured] = useState<string | null>(null);
  const [sideCaptured, setSideCaptured] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Simulated real-time pose guidance feedback
  const [feedback, setFeedback] = useState<PoseFeedback>({
    isAligned: true,
    distanceStatus: 'optimal',
    lightingQuality: 'good',
    postureCheck: {
      isFullBodyVisible: true,
      isFrontFacing: true,
      areArmsSpread: true,
      areLegsSeparated: true,
    },
    guidanceMessage: t('cameraW3.poseAlignedGuidance'),
  });

  // Start web camera stream
  const startCamera = async () => {
    setPermissionError(null);
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setCameraActive(true);
        }
      } else {
        throw new Error(t('cameraW3.cameraApiUnsupported'));
      }
    } catch (err: unknown) {
      console.warn('Camera stream error, activating simulation mode:', err);
      setPermissionError(t('cameraW3.webcamFallbackError'));
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
      setCameraActive(false);
    }
  };

  // Simulate countdown and take photo
  const triggerCapture = () => {
    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          performCapture();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const performCapture = () => {
    const viewLabel = activeView === 'front' ? t('cameraW3.frontPoseLabel') : t('cameraW3.sidePoseLabel');
    const dummyImage = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" fill="%230f172a"><rect width="100%" height="100%"/><text x="50%" y="50%" fill="%2306b6d4" font-family="sans-serif" font-size="24" text-anchor="middle">${t('cameraW3.capturedSvgLabel', { view: viewLabel })}</text></svg>`;
    
    if (activeView === 'front') {
      setFrontCaptured(dummyImage);
      setActiveView('side');
      setFeedback({
        isAligned: true,
        distanceStatus: 'optimal',
        lightingQuality: 'good',
        postureCheck: {
          isFullBodyVisible: true,
          isFrontFacing: false,
          areArmsSpread: false,
          areLegsSeparated: true,
        },
        guidanceMessage: t('cameraW3.frontCapturedTurnSide'),
      });
    } else {
      setSideCaptured(dummyImage);
      if (onCaptureCompleted) {
        onCaptureCompleted(frontCaptured || dummyImage, dummyImage);
      }
    }
  };

  const resetCaptures = () => {
    setFrontCaptured(null);
    setSideCaptured(null);
    setActiveView('front');
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {/* Viewport & Controls header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Camera className="w-5 h-5 text-cyan-400" />
            {t('cameraW3.moduleTitle')}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {t('cameraW3.moduleSubtitle')}
          </p>
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-900/90 border border-white/10">
          <button
            onClick={() => setActiveView('front')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              activeView === 'front'
                ? 'bg-cyan-500 text-white shadow-md shadow-cyan-500/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {t('cameraW3.tabFront')} {frontCaptured && '✓'}
          </button>
          <button
            onClick={() => setActiveView('side')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              activeView === 'side'
                ? 'bg-cyan-500 text-white shadow-md shadow-cyan-500/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {t('cameraW3.tabSide')} {sideCaptured && '✓'}
          </button>
        </div>
      </div>

      {/* Main Viewfinder Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Camera Viewfinder Box */}
        <div className="lg:col-span-2 relative aspect-[4/3] sm:aspect-[16/10] bg-slate-950 rounded-2xl overflow-hidden border border-white/10 shadow-2xl flex items-center justify-center">
          {/* Real video or simulation fallback */}
          {cameraActive ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover transform -scale-x-100"
            />
          ) : (
            <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-900 to-[#080c14]">
              <div className="w-16 h-16 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center mb-4 text-cyan-400 animate-pulse">
                <Camera className="w-8 h-8" />
              </div>
              <p className="text-sm font-semibold text-slate-200">{t('cameraW3.viewfinderTitle')}</p>
              <p className="text-xs text-slate-400 max-w-sm mt-1">
                {t('cameraW3.viewfinderDesc')}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={startCamera}
                className="mt-4"
                icon={<Camera className="w-3.5 h-3.5" />}
              >
                {t('cameraW3.activateWebcam')}
              </Button>
            </div>
          )}

          {/* SVG Silhouette Pose Overlay */}
          <PoseGuideOverlay mode={activeView} isAligned={feedback.isAligned} />

          {/* Countdown Display */}
          {countdown !== null && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-30">
              <span className="text-8xl font-black text-cyan-400 animate-ping">
                {countdown}
              </span>
            </div>
          )}

          {/* Viewfinder Status Overlay Bar */}
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-20 pointer-events-none">
            <Badge variant="indigo" dot>
              {activeView === 'front' ? t('cameraW3.angleFront') : t('cameraW3.angleSide')}
            </Badge>

            <div className="flex items-center gap-2">
              <Badge variant={feedback.lightingQuality === 'good' ? 'moss' : 'ochre'}>
                <Sun className="w-3 h-3 mr-1 inline" /> {t('cameraW3.lightingGood')}
              </Badge>
              <Badge variant="indigo">
                <UserCheck className="w-3 h-3 mr-1 inline" /> {t('cameraW3.fullBodyOk')}
              </Badge>
            </div>
          </div>

          {/* Live Instruction Banner at Bottom */}
          <div className="absolute bottom-4 left-4 right-4 z-20 flex items-center justify-between bg-slate-900/85 backdrop-blur-md px-4 py-3 rounded-xl border border-white/10">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-medium text-slate-200">
                {feedback.guidanceMessage}
              </span>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={triggerCapture}
              disabled={countdown !== null}
              icon={<Camera className="w-3.5 h-3.5" />}
            >
              {t('cameraW3.captureBtn', { status: countdown ?? t('cameraW3.readyStatus') })}
            </Button>
          </div>
        </div>

        {/* Pose Inspection & Calibration Guide Card */}
        <div className="flex flex-col gap-4">
          <div className="p-5 rounded-2xl glass-panel flex flex-col gap-4">
            <h3 className="font-semibold text-sm text-slate-200 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-cyan-400" /> {t('cameraW3.poseStandardsTitle')}
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-900/60 border border-white/5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-200">{t('cameraW3.aPoseTitle')}</span>
                  <p className="text-slate-400 mt-0.5">{t('cameraW3.aPoseDesc')}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-900/60 border border-white/5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-200">{t('cameraW3.distanceTitle')}</span>
                  <p className="text-slate-400 mt-0.5">{t('cameraW3.distanceDesc')}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-900/60 border border-white/5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-200">{t('cameraW3.clothingTitle')}</span>
                  <p className="text-slate-400 mt-0.5">{t('cameraW3.clothingDesc')}</p>
                </div>
              </div>
            </div>

            {/* Captured Photos Preview */}
            <div className="pt-2 border-t border-white/10">
              <span className="text-xs font-semibold text-slate-400 block mb-2">{t('cameraW3.capturedPhotosLabel')}</span>
              <div className="grid grid-cols-2 gap-3">
                <div className="h-24 rounded-lg border border-dashed border-white/15 bg-slate-950/60 flex items-center justify-center text-center p-2">
                  {frontCaptured ? (
                    <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t('cameraW3.frontDone')}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500">{t('cameraW3.noFrontPhoto')}</span>
                  )}
                </div>
                <div className="h-24 rounded-lg border border-dashed border-white/15 bg-slate-950/60 flex items-center justify-center text-center p-2">
                  {sideCaptured ? (
                    <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t('cameraW3.sideDone')}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500">{t('cameraW3.noSidePhoto')}</span>
                  )}
                </div>
              </div>

              {(frontCaptured || sideCaptured) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetCaptures}
                  className="w-full mt-3 text-xs text-slate-400 hover:text-rose-400"
                  icon={<RefreshCw className="w-3 h-3" />}
                >
                  {t('cameraW3.retakeAll')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
