import { useEffect, useMemo, useRef, useState } from 'react';
import QrScanner from 'qr-scanner';
import { Camera, CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react';
import Header from '../components/Header';
import Sidebar from '../components/Sidebar';
import Footer from '../components/Footer';
import { apiRequest } from '../lib/api';
import { API_BASE_URL } from '../lib/apiConfig';

type ScanState = 'idle' | 'scanning' | 'validating' | 'confirming' | 'saving' | 'success' | 'error';

type MatchedMember = {
  id: string;
  generated_id: string;
  first_name: string | null;
  last_name: string | null;
  gender: string | null;
};

function getDeviceId(): string {
  const key = 'attendance:device-id';
  const stored = window.localStorage.getItem(key);
  if (stored) return stored;
  const id = crypto.randomUUID();
  window.localStorage.setItem(key, id);
  return id;
}

export default function AttendanceScan() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [state, setState] = useState<ScanState>('idle');
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [matchedMember, setMatchedMember] = useState<MatchedMember | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastConfirmed, setLastConfirmed] = useState<{ name: string; time: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const busyRef = useRef(false);

  const stopScanning = () => {
    scannerRef.current?.stop();
    scannerRef.current?.destroy();
    scannerRef.current = null;
  };

  const handleDecoded = async (raw: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    stopScanning();
    setError(null);
    setState('validating');
    setScannedAt(new Date().toISOString());

    try {
      const response = await apiRequest<{ data: MatchedMember }>(`${API_BASE_URL}/api/attendance/scans/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: raw }),
      });
      setPendingToken(raw);
      setMatchedMember(response.data);
      setState('confirming');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Badge non reconnu.');
      setState('error');
    } finally {
      busyRef.current = false;
    }
  };

  const startScanning = () => {
    setError(null);
    setPendingToken(null);
    setScannedAt(null);
    setMatchedMember(null);
    setLastConfirmed(null);
    busyRef.current = false;
    setState('scanning');
  };

  useEffect(() => {
    if (state !== 'scanning' || !videoRef.current) return;

    const scanner = new QrScanner(videoRef.current, (result) => void handleDecoded(result.data), {
      preferredCamera: 'environment',
      highlightScanRegion: true,
      highlightCodeOutline: true,
    });
    scannerRef.current = scanner;

    scanner.start().catch((err) => {
      console.error('Camera error:', err);
      setError("Impossible d'accéder à la caméra. Vérifiez l'autorisation caméra de l'application.");
      setState('error');
    });

    return () => {
      scanner.stop();
      scanner.destroy();
      if (scannerRef.current === scanner) scannerRef.current = null;
    };
  }, [state]);

  useEffect(() => () => stopScanning(), []);

  const handleValidate = async () => {
    if (!matchedMember || !pendingToken || !scannedAt) return;
    setState('saving');
    setError(null);

    try {
      const response = await apiRequest<{ data: { outcome: 'accepted' | 'duplicate'; scannedAt: string | null } }>(
        `${API_BASE_URL}/api/attendance/scans/confirm`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: pendingToken,
            scannedAt,
            clientOpId: crypto.randomUUID(),
            deviceId: getDeviceId(),
          }),
        },
      );
      if (response.data.outcome === 'duplicate') {
        setError('Ce membre a déjà été scanné dans les deux dernières minutes.');
        setState('error');
        return;
      }
      setLastConfirmed({
        name: `${matchedMember.first_name ?? ''} ${matchedMember.last_name ?? ''}`.trim(),
        time: new Date(response.data.scannedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      });
      setState('success');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer le passage");
      setState('error');
    }
  };

  const genderLabel = useMemo(() => {
    if (matchedMember?.gender === 'male') return 'ذكر';
    if (matchedMember?.gender === 'female') return 'أنثى';
    return '';
  }, [matchedMember]);

  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="flex-1 container mx-auto px-4 py-8 max-w-xl">
          <div className="mb-6">
            <h1 className="section-title">Scanner la présence</h1>
            <p className="text-gray-600 text-sm">Scannez le badge personnel du membre. Une connexion Internet est nécessaire pour valider le badge et enregistrer la présence.</p>
          </div>

          <div className="mb-6 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
            <AlertTriangle size={18} className="shrink-0" />
            Les badges sont vérifiés par le serveur; la clé de chiffrement ne quitte jamais le serveur.
          </div>

          <div className="bg-white rounded-lg shadow-md p-6">
            {state === 'idle' && (
              <button
                onClick={startScanning}
                className="btn btn-primary w-full flex items-center justify-center gap-2 py-4 focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
              >
                <Camera size={20} />
                Démarrer le scan
              </button>
            )}

            {state === 'scanning' && (
              <div>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full rounded-lg bg-black aspect-square object-cover"
                />
                <button
                  onClick={() => {
                    stopScanning();
                    setState('idle');
                  }}
                  className="mt-4 w-full text-gray-600 font-medium py-2"
                >
                  Annuler
                </button>
              </div>
            )}

            {(state === 'validating' || state === 'saving') && (
              <div className="flex flex-col items-center py-8 gap-3 text-gray-600">
                <Loader2 className="animate-spin" size={28} />
                {state === 'validating' ? 'Vérification du badge...' : 'Enregistrement en cours...'}
              </div>
            )}

            {state === 'confirming' && matchedMember && (
              <div className="text-center">
                <p className="text-sm text-gray-500 mb-3">Voici la personne devant vous :</p>
                <div className="bg-gray-50 rounded-xl border border-gray-200 p-6 mb-5">
                  <h2 className="text-2xl font-bold text-gray-900">
                    {matchedMember.first_name} {matchedMember.last_name}
                  </h2>
                  <span className="inline-block mt-2 px-4 py-1 rounded-full bg-red-50 text-shm-red font-bold">
                    {matchedMember.generated_id}
                  </span>
                  {genderLabel && <p className="text-gray-500 text-sm mt-2">{genderLabel}</p>}
                  {scannedAt && (
                    <p className="text-gray-500 text-sm mt-2">
                      Scanné à {new Date(scannedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  )}
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={startScanning}
                    className="flex-1 flex items-center justify-center gap-2 border-2 border-gray-300 text-gray-700 font-semibold py-3 rounded-lg"
                  >
                    <XCircle size={18} />
                    Ce n'est pas la bonne personne
                  </button>
                  <button
                    onClick={handleValidate}
                    className="flex-1 flex items-center justify-center gap-2 bg-shm-red text-white font-semibold py-3 rounded-lg"
                  >
                    <CheckCircle2 size={18} />
                    Confirmer la présence
                  </button>
                </div>
              </div>
            )}

            {state === 'success' && lastConfirmed && (
              <div className="text-center py-6">
                <CheckCircle2 className="mx-auto text-emerald-500 mb-3" size={48} />
                <p className="font-semibold text-gray-900">
                  Présence enregistrée pour {lastConfirmed.name} à {lastConfirmed.time}
                </p>
                <button
                  onClick={startScanning}
                  className="mt-5 w-full bg-shm-red text-white font-semibold py-3 rounded-lg"
                >
                  Scanner un autre membre
                </button>
              </div>
            )}

            {state === 'error' && (
              <div className="text-center py-6">
                <XCircle className="mx-auto text-red-500 mb-3" size={40} />
                <p className="text-red-600 text-sm mb-5">{error}</p>
                <button onClick={startScanning} className="w-full bg-shm-red text-white font-semibold py-3 rounded-lg">
                  Réessayer
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
