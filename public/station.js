(() => {
  const outputs = [['led1','LED 1'], ['led2','LED 2'], ['buzzer','Buzzer']];
  const metrics = [['temperature','Température','°C'], ['humidity','Humidité','%']];
  function httpUrl(input) {
    const url = new URL(input.includes('://') ? input : 'http://' + input);
    if (url.protocol !== 'http:' || url.username || url.password) throw Error('Adresse HTTP locale attendue.');
    return url;
  }
  class Station extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `<header><strong>◉ &nbsp; Station IoT</strong><small>Réseaux IoT / ESP32</small></header><main>
      <h1>Tableau de bord</h1><p id="status" role="status"></p><p id="anomaly" class="anomaly" role="status"></p><p id="gas" class="secondary"></p>
      <details><summary>Connexion à la maquette</summary><form>
      <label>Adresse de l’ESP32<input name="host" placeholder="192.168.1.42" required></label>
      <button>Connecter</button></form><div class="buttons"><button id="demo">Revenir en démonstration</button></div></details>
      <div class="grid">${metrics.map(([id,label,unit])=>`<article class="metric"><h2>${label} · DHT11</h2><span class="value" id="${id}">—</span><span class="unit">${unit}</span><span class="secondary" id="${id}Dht21">DHT21 : —</span><svg class="trend" viewBox="0 0 300 46" preserveAspectRatio="none" aria-hidden="true"><polyline id="${id}line" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></article>`).join('')}</div>
      <p class="meta" id="time"></p><div class="grid">
      <section class="panel"><h2>Caméra USB</h2><div class="view"><span id="caption"></span><video hidden autoplay muted playsinline aria-label="Vidéo en direct"></video></div><label>Source vidéo <select id="source"><option value="">Caméra par défaut</option></select></label><button id="video">Démarrer la caméra</button></section>
      <section class="panel"><h2>Commandes</h2>${outputs.map(([id,label])=>`<div class="row"><strong>${label}</strong><button data-id="${id}" aria-label="${label}"></button></div>`).join('')}</section></div></main>`;
      this.el = sel => this.querySelector(sel);
      this.form = this.el('form');
      this.form.onsubmit = e => {
        e.preventDefault();
        try {
          const host = httpUrl(this.form.elements.host.value.trim()).origin;
          this.reset(host);
        } catch { this.status('Vérifie les adresses HTTP des cartes.'); }
      };
      this.el('#demo').onclick = () => this.reset('');
      this.stopVideo();
      this.el('#video').onclick = () => this.stream ? this.stopVideo() : this.startVideo();
      this.el('#source').onchange = () => this.startVideo();
      for (const [id] of outputs) this.el('[data-id="'+id+'"]').onclick = () => this.toggle(id);
      this.reset('');
    }
    disconnectedCallback() { clearInterval(this.timer); this.version++; this.stopVideo(); }
    status(msg) { this.el('#status').textContent = msg; }
    reset(host) {
      clearInterval(this.timer);
      this.version = (this.version || 0) + 1;
      this.host = host; this.busy = false; this.online = false;
      this.samples = {temperature:[], humidity:[]};
      this.data = {temperature:null, humidity:null, temperatureDht21:null, humidityDht21:null, anomaly:null, led1:false, led2:false, buzzer:false};
      this.el('#time').textContent = 'En attente de mesures';
      this.render(); this.refresh();
      this.timer = setInterval(() => this.refresh(), 2500);
    }
    stopVideo(message = 'Caméra en pause') {
      this.cameraVersion = (this.cameraVersion || 0) + 1;
      this.stream?.getTracks().forEach(track => track.stop());
      this.stream = null;
      const video = this.el('video');
      video.srcObject = null;
      video.hidden = true;
      this.el('#caption').hidden = false;
      this.el('#caption').textContent = message;
      this.el('#video').textContent = 'Démarrer la caméra';
      this.el('#video').disabled = false;
    }
    async startVideo() {
      this.stopVideo('Ouverture de la caméra…');
      const version = this.cameraVersion;
      const source = this.el('#source');
      if (!navigator.mediaDevices?.getUserMedia) {
        this.stopVideo('Ouvre le tableau de bord sur http://localhost:4200 pour accéder à la caméra.');
        return;
      }
      this.el('#video').disabled = true;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: source.value ? {deviceId: {exact: source.value}} : true,
          audio: false
        });
        if (version !== this.cameraVersion) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        this.stream = stream;
        const track = stream.getVideoTracks()[0];
        track.onended = () => { if (this.stream === stream) this.stopVideo('Caméra déconnectée'); };
        this.el('video').srcObject = stream;
        await this.el('video').play();
        if (version !== this.cameraVersion) return;
        this.el('video').hidden = false;
        this.el('#caption').hidden = true;
        this.el('#video').textContent = 'Arrêter la caméra';
        this.el('#video').disabled = false;
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (version !== this.cameraVersion) return;
        source.replaceChildren(new Option('Caméra par défaut', ''));
        for (const device of devices.filter(d => d.kind === 'videoinput')) {
          source.add(new Option(device.label || 'Caméra ' + source.length, device.deviceId));
        }
        source.value = track.getSettings().deviceId || '';
      } catch (e) {
        if (version !== this.cameraVersion) return;
        this.stopVideo(e.name === 'NotAllowedError' ? 'Autorise la caméra dans le navigateur puis réessaie.' :
          'Caméra indisponible. Vérifie la prise USB et ferme les autres applications vidéo.');
        source.value = '';
      }
    }
    async request(path, method = 'GET') {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      try {
        const r = await fetch(this.host + path, {method, signal:controller.signal,cache:'no-store'});
        if (!r.ok) throw Error('HTTP ' + r.status);
        const data = await r.json();
        if (!outputs.every(([id])=> typeof data[id] === 'boolean') ||
            !metrics.every(([id])=> data[id] === null || Number.isFinite(data[id])) ||
            !['temperatureDht21','humidityDht21'].every(id=> !(id in data) || data[id] === null || Number.isFinite(data[id])) ||
            !(data.gasAdc === undefined || Number.isInteger(data.gasAdc)) ||
            !(data.gasAlert === undefined || data.gasAlert === null || typeof data.gasAlert === 'boolean') ||
            !(data.anomaly === undefined || data.anomaly === null || typeof data.anomaly === 'boolean')) throw Error('Format inattendu');
        return data;
      } finally { clearTimeout(timeout); }
    }
    async refresh(command) {
      if (this.busy) return;
      const version = this.version;
      this.busy = true;
      if (command) this.render();
      try {
        if (this.host) {
          if (!this.online) this.status('Connexion à l’ESP32…');
          const data = await this.request(command || '/api/state', command ? 'POST' : 'GET');
          if (version !== this.version) return;
          this.data = data;
        } else {
          const t = Date.now()/15000;
          this.data.temperature = 23.4+Math.sin(t)*1.3; this.data.humidity = 52+Math.cos(t)*4;
          this.data.temperatureDht21 = 23.6+Math.sin(t)*1.2; this.data.humidityDht21 = 51.5+Math.cos(t)*3.8;
          this.data.gasAdc = 650; this.data.gasAlert = false; this.data.anomaly = false;
        }
        this.online = true;
        this.status(this.host ? 'ESP32 connecté · '+this.host : 'Mode démonstration · mesures et commandes simulées');
        if (!command) for (const [id] of metrics) {
          if (this.data[id] === null) this.samples[id] = [];
          else this.samples[id] = [...this.samples[id],this.data[id]].slice(-24);
        }
        this.el('#time').textContent = 'Dernière lecture à '+new Date().toLocaleTimeString('fr-FR')+' · actualisation toutes les 2,5 s'+(this.data.temperature === null || this.data.humidity === null ? ' · lecture DHT indisponible' : '');
      } catch {
        if (version !== this.version) return;
        this.online = false;
        this.data.anomaly = null;
        this.status('ESP32 inaccessible · vérifie son adresse et le réseau Wi-Fi. Nouvelle tentative automatique.');
        this.samples = {temperature:[],humidity:[]};
      } finally {
        if (version === this.version) { this.busy = false; this.render(); }
      }
    }
    toggle(id) {
      if (!this.online || this.busy) return;
      if (this.host) { this.refresh('/api/output?id='+id+'&on='+(this.data[id]?'0':'1')); return; }
      this.data[id] = !this.data[id]; this.render();
    }
    render() {
      for (const [id,,unit] of metrics) {
        const value = this.data[id], s = this.samples[id];
        this.el('#'+id).textContent = this.online && value !== null ? value.toLocaleString('fr-FR',{minimumFractionDigits:1,maximumFractionDigits:1}) : '—';
        const dht21Value = this.data[id+'Dht21'];
        this.el('#'+id+'Dht21').textContent = 'DHT21 : '+(this.online && Number.isFinite(dht21Value) ? dht21Value.toLocaleString('fr-FR',{minimumFractionDigits:1,maximumFractionDigits:1})+unit : '—');
        const min = Math.min(...s), span = Math.max(2,Math.max(...s)-min);
        this.el('#'+id+'line').setAttribute('points',s.map((v,i)=> (300*i/23)+','+(40-32*(v-min)/span)).join(' '));
      }
      const anomaly = this.data.anomaly;
      this.el('#anomaly').textContent = anomaly === true ? 'Anomalie détectée' :
        anomaly === false ? 'Aucune anomalie' : 'État d’anomalie indisponible';
      this.el('#anomaly').dataset.state = anomaly === true ? 'alert' : anomaly === false ? 'normal' : 'unknown';
      const gasAlert = this.data.gasAlert;
      this.el('#gas').textContent = this.online && Number.isInteger(this.data.gasAdc) ?
        'MQ-4 : '+this.data.gasAdc+' ADC'+(gasAlert === null ? ' · seuil à calibrer' : gasAlert ? ' · gaz détecté' : ' · sous le seuil') :
        'MQ-4 : mesure indisponible';
      for (const [id] of outputs) {
        const b = this.el('[data-id="'+id+'"]');
        b.disabled = !this.online || this.busy;
        b.setAttribute('aria-pressed',String(this.online && this.data[id]));
        b.textContent = !this.online ? 'Inconnu' : this.data[id] ? 'Activé' : 'Désactivé';
      }
    }
  }
  customElements.define('station-iot', Station);
})();
