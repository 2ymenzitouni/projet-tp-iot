import { useEffect, useRef, useState } from 'react';

const EMPTY_STATE = {
  status: 'idle',
  serial_connected: false,
  camera_connected: false,
  temperature: null,
  humidity: null,
  gas_value: null,
  gas_status: 'WAITING',
  anomaly: null,
  led_on: false,
  detections: [],
  fps: null,
  error: null,
  updated_at: null,
};

function Icon({ name, size = 20 }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };

  const paths = {
    leaf: <><path d="M20 4c-8 0-13 3-13 9a5 5 0 0 0 5 5c6 0 8-7 8-14Z" /><path d="M4 21c3-6 7-9 12-12" /></>,
    temperature: <><path d="M14 14.76V5a3 3 0 0 0-6 0v9.76a5 5 0 1 0 6 0Z" /><path d="M11 11v7" /></>,
    humidity: <><path d="M12 3.5S5.5 11 5.5 15a6.5 6.5 0 0 0 13 0c0-4-6.5-11.5-6.5-11.5Z" /><path d="M9 16a3 3 0 0 0 3 3" /></>,
    gas: <><path d="M12 22c4.2 0 7-2.8 7-6.5 0-2.6-1.6-4.8-4-6.5.2 2-1 3.1-2 3.5.2-4-1.7-7.3-5-9.5.2 4.2-3 6.8-3 11.2C5 18.5 7.8 22 12 22Z" /><path d="M12 22c-1.8 0-3-1.3-3-3.1 0-1.3.8-2.4 2.2-3.7.1 1.4.8 2.2 1.6 2.6" /></>,
    camera: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
    activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
    check: <><path d="m5 12 4 4L19 6" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    plug: <><path d="M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4" /></>,
    bulb: <><path d="M9 18h6M10 22h4M8 14a6 6 0 1 1 8 0c-.8.6-1 1.3-1 2H9c0-.7-.2-1.4-1-2Z" /></>,
  };

  return <svg {...common}>{paths[name] || paths.leaf}</svg>;
}

function displayNumber(value, digits = 1) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function timeLabel(value) {
  return value
    ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Waiting for readings';
}

function MetricCard({ icon, label, value, unit, note, tone }) {
  return (
    <article className={`metric-card ${tone}`}>
      <div className="metric-top">
        <span className="metric-icon"><Icon name={icon} /></span>
        <span className="metric-label">{label}</span>
      </div>
      <div className="metric-reading">
        <strong>{value}</strong><span>{unit}</span>
      </div>
      <p className="metric-note">{note}</p>
    </article>
  );
}

function App() {
  const [mode, setMode] = useState('demo');
  const [data, setData] = useState(EMPTY_STATE);
  const [apiError, setApiError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const demoStart = useRef(Date.now());

  useEffect(() => {
    if (mode !== 'demo') return undefined;

    const updateDemo = () => {
      const elapsed = (Date.now() - demoStart.current) / 1000;
      const alert = Math.floor(elapsed / 16) % 2 === 1;
      const next = {
        ...EMPTY_STATE,
        status: 'running',
        serial_connected: true,
        camera_connected: false,
        temperature: 23.4 + Math.sin(elapsed / 5) * 1.1,
        humidity: 57 + Math.cos(elapsed / 6) * 4,
        gas_value: alert ? 1930 + Math.round(Math.sin(elapsed) * 45) : 720 + Math.round(Math.sin(elapsed / 3) * 80),
        gas_status: alert ? 'GAS DETECTED' : 'NORMAL',
        anomaly: alert,
        led_on: alert,
        detections: [{ label: alert ? 'Leaf spot' : 'Healthy leaf', confidence: alert ? 0.91 : 0.98 }],
        fps: 24,
        updated_at: new Date().toISOString(),
      };
      setData(next);
      setLastUpdated(new Date());
      setApiError('');
    };

    updateDemo();
    const timer = window.setInterval(updateDemo, 1200);
    return () => window.clearInterval(timer);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'live') return undefined;
    let active = true;

    const loadState = async () => {
      try {
        const response = await fetch('/api/state', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Local service responded with HTTP ${response.status}`);
        const state = await response.json();
        if (!active) return;
        setData({ ...EMPTY_STATE, ...state });
        setApiError('');
        setLastUpdated(new Date());
      } catch (error) {
        if (!active) return;
        setApiError(`Cannot reach the local Python service. Start it with “python backend.py”. ${error.message}`);
        setData({ ...EMPTY_STATE, status: 'offline' });
      }
    };

    loadState();
    const timer = window.setInterval(loadState, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [mode]);

  async function sendAction(action) {
    setBusy(true);
    setApiError('');
    try {
      const response = await fetch(`/api/${action}`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Local service responded with HTTP ${response.status}`);
      setData({ ...EMPTY_STATE, ...result });
      setLastUpdated(new Date());
    } catch (error) {
      setApiError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const isLive = mode === 'live';
  const isRunning = data.status === 'running' || data.status === 'starting';
  const gasAlert = data.gas_status === 'GAS DETECTED';
  const gasReadingAvailable = Number.isFinite(data.gas_value);
  const detections = data.detections || [];
  const latestDetection = detections[0];
  const anomalyLabel = data.anomaly === true ? 'Needs attention' : data.anomaly === false ? 'Healthy' : 'Waiting';

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Verdant dashboard home">
          <span className="brand-mark"><Icon name="leaf" size={22} /></span>
          <span><strong>verdant</strong><small>GREENHOUSE MONITOR</small></span>
        </a>
        <div className="topbar-right">
          <span className={`connection-pill ${isLive && data.serial_connected ? 'is-connected' : ''}`}>
            <i />{isLive ? (data.serial_connected ? 'Device connected' : 'Device offline') : 'Demo environment'}
          </span>
          <div className="mode-switch" aria-label="Dashboard mode">
            <button className={mode === 'demo' ? 'selected' : ''} onClick={() => setMode('demo')}>Demo</button>
            <button className={mode === 'live' ? 'selected' : ''} onClick={() => setMode('live')}>Live</button>
          </div>
        </div>
      </header>

      <main className="dashboard">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">SMART GREENHOUSE <span> / </span> OVERVIEW</p>
            <h1>Growing conditions,<br className="desktop-break" /> at a glance.</h1>
            <p className="welcome-copy">A clear view of your environment and plant health.</p>
          </div>
          <div className="session-card">
            <span className={`session-indicator ${isRunning ? 'active' : ''}`} />
            <div className="session-copy">
              <strong>{isLive ? (data.status === 'starting' ? 'Starting station…' : isRunning ? 'Monitoring active' : 'Station stopped') : 'Previewing sample data'}</strong>
              <span>{isLive ? `Updated ${timeLabel(data.updated_at || lastUpdated?.toISOString())}` : 'Live readings are simulated'}</span>
            </div>
            {isLive && (
              <button className={`primary-button ${isRunning ? 'stop-button' : ''}`} onClick={() => sendAction(isRunning ? 'stop' : 'start')} disabled={busy || data.status === 'stopping'}>
                {busy ? 'Please wait…' : isRunning ? 'Stop' : 'Start monitoring'}
              </button>
            )}
          </div>
        </section>

        {(apiError || (isLive && data.error)) && (
          <div className="error-banner" role="alert">{apiError || data.error}</div>
        )}

        <section className="metrics-grid" aria-label="Current greenhouse readings">
          <MetricCard icon="temperature" label="Air temperature" value={displayNumber(data.temperature)} unit="°C" note="DHT22 sensor" tone="sage" />
          <MetricCard icon="humidity" label="Air humidity" value={displayNumber(data.humidity)} unit="%" note="DHT22 sensor" tone="blue" />
          <MetricCard icon="gas" label="Gas level" value={Number.isFinite(data.gas_value) ? data.gas_value : '—'} unit="ADC" note={gasAlert ? 'Above alert threshold' : 'MQ-2 · raw reading'} tone={gasAlert ? 'amber' : 'sand'} />
          <article className={`metric-card ${data.anomaly === true ? 'rose' : 'sage'}`}>
            <div className="metric-top">
              <span className="metric-icon"><Icon name="leaf" /></span>
              <span className="metric-label">Plant health</span>
            </div>
            <div className="health-reading"><strong>{anomalyLabel}</strong><span className={`health-dot ${data.anomaly === true ? 'alert' : ''}`} /></div>
            <p className="metric-note">{latestDetection ? `${latestDetection.label} · ${Math.round(latestDetection.confidence * 100)}% confidence` : 'YOLO detection status'}</p>
          </article>
        </section>

        <section className="content-grid">
          <article className="camera-card">
            <div className="section-heading">
              <div><p className="eyebrow">CAMERA</p><h2>Plant inspection</h2></div>
              <span className={`tag ${isLive && data.camera_connected ? 'tag-live' : ''}`}><i />{isLive && data.camera_connected ? 'LIVE FEED' : 'CAMERA'}</span>
            </div>
            <div className={`camera-frame ${isLive && data.camera_connected ? 'has-feed' : ''}`}>
              {isLive && data.camera_connected ? (
                <img src="/video_feed" alt="Live camera feed with YOLO plant-health annotations" />
              ) : (
                <div className="camera-placeholder">
                  <div className="plant-art" aria-hidden="true">
                    <span className="art-sun" /><span className="art-stem" />
                    <span className="art-leaf leaf-left" /><span className="art-leaf leaf-right" />
                    <span className="art-pot" />
                  </div>
                  <strong>{isLive ? (data.status === 'starting' ? 'Connecting to camera…' : 'Camera feed unavailable') : 'Your camera preview appears here'}</strong>
                  <span>{isLive ? 'Start monitoring and check that the camera is connected.' : 'Switch to Live and start monitoring to connect your USB camera.'}</span>
                </div>
              )}
              {isLive && data.camera_connected && <span className="feed-overlay"><i /> YOLO ANNOTATION</span>}
            </div>
            <div className="camera-footer">
              <span><Icon name="activity" size={16} /> {Number.isFinite(data.fps) ? `${Math.round(data.fps)} FPS` : 'Inference ready'}</span>
              <span>{detections.length} {detections.length === 1 ? 'object' : 'objects'} detected</span>
            </div>
          </article>

          <div className="side-column">
            <article className={`health-card ${data.anomaly === true ? 'needs-attention' : ''}`}>
              <div className="section-heading">
                <div><p className="eyebrow">AI INSIGHT</p><h2>Latest assessment</h2></div>
                <span className="assessment-icon"><Icon name={data.anomaly === true ? 'activity' : 'check'} /></span>
              </div>
              <div className="assessment-status">{data.anomaly === true ? 'Anomaly detected' : data.anomaly === false ? 'Plant looks healthy' : 'Waiting for analysis'}</div>
              <p className="assessment-copy">{latestDetection ? `${latestDetection.label} identified by the camera model.` : 'YOLO will report plant detections when the camera is running.'}</p>
              <div className="assessment-rule"><span>Detection confidence</span><strong>{latestDetection ? `${Math.round(latestDetection.confidence * 100)}%` : '—'}</strong></div>
              <div className="confidence-track"><span style={{ width: `${latestDetection ? Math.max(0, Math.min(100, latestDetection.confidence * 100)) : 0}%` }} /></div>
            </article>

            <article className="device-card">
              <div className="section-heading compact">
                <div><p className="eyebrow">HARDWARE</p><h2>Device status</h2></div>
              </div>
              <div className="device-row">
                <span className="device-icon"><Icon name="plug" size={18} /></span>
                <span className="device-name"><strong>ESP32 serial</strong><small>{isLive ? (data.serial_connected ? 'Connected over USB' : 'Not connected') : 'Ready in live mode'}</small></span>
                <span className={`device-state ${isLive && data.serial_connected ? 'ok' : ''}`} />
              </div>
              <div className="device-row">
                <span className="device-icon"><Icon name="camera" size={18} /></span>
                <span className="device-name"><strong>USB camera</strong><small>{isLive ? (data.camera_connected ? 'Capturing video' : 'Not connected') : 'Ready in live mode'}</small></span>
                <span className={`device-state ${isLive && data.camera_connected ? 'ok' : ''}`} />
              </div>
              <div className="device-row">
                <span className="device-icon"><Icon name="bulb" size={18} /></span>
                <span className="device-name"><strong>Indicator LED</strong><small>{data.led_on ? 'On · anomaly detected' : isLive && !data.serial_connected ? 'Unknown' : 'Off'}</small></span>
                <span className={`device-state ${data.led_on ? 'warning' : ''}`} />
              </div>
              <div className="device-row last">
                <span className="device-icon"><Icon name="activity" size={18} /></span>
                <span className="device-name"><strong>Gas buzzer</strong><small>{gasAlert ? 'Alert active' : isLive && !gasReadingAvailable ? 'Waiting for gas reading' : 'Standby'}</small></span>
                <span className={`device-state ${gasAlert ? 'warning' : ''}`} />
              </div>
            </article>
          </div>
        </section>

        <footer className="dashboard-footer">
          <span><Icon name="leaf" size={16} /> Verdant <span className="footer-divider">·</span> Local greenhouse monitoring</span>
          <span>{isLive ? 'Your camera and sensor data stay on this computer.' : 'Demo values are simulated and are not sensor readings.'}</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
