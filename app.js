const CONFIG = {
  FISH_SPECIES: {
    tilapia: { name: '罗非鱼', emoji: '🐟', ammoniaProduction: 0.008, growthRate: 0.05,
      tempMin: 24, tempMax: 30, phMin: 6.5, phMax: 8.5, baseSize: 5 },
    koi: { name: '锦鲤', emoji: '🐠', ammoniaProduction: 0.005, growthRate: 0.03,
      tempMin: 18, tempMax: 26, phMin: 7, phMax: 8.5, baseSize: 8 },
    goldfish: { name: '金鱼', emoji: '🐡', ammoniaProduction: 0.003, growthRate: 0.02,
      tempMin: 16, tempMax: 24, phMin: 6.5, phMax: 8, baseSize: 3 }
  },
  PLANT_SPECIES: {
    lettuce: { name: '生菜', emoji: '🥬', nitrateUptake: 0.02, growthRate: 3.33,
      tempMin: 18, tempMax: 26, phMin: 6, phMax: 7, daysToMature: 30 },
    mint: { name: '薄荷', emoji: '🌿', nitrateUptake: 0.01, growthRate: 2.22,
      tempMin: 20, tempMax: 28, phMin: 6.5, phMax: 7.5, daysToMature: 45 },
    tomato: { name: '番茄', emoji: '🍅', nitrateUptake: 0.03, growthRate: 1.25,
      tempMin: 22, tempMax: 28, phMin: 6, phMax: 6.8, daysToMature: 80 }
  },
  ALERT_THRESHOLDS: {
    ammonia: { warn: 0.5, danger: 2, suggestion: '换水30%、减少喂食量、确保硝化系统正常运作' },
    nitrite: { warn: 0.1, danger: 0.5, suggestion: '换水20%、检查过滤系统、增加曝气' },
    nitrate: { warn: 100, danger: 150, suggestion: '增加更多植物、部分换水、减少鱼只密度' },
    ph: { warnLow: 6.5, warnHigh: 7.8, dangerLow: 6, dangerHigh: 8.5,
      suggestion: '使用pH调节剂调整至6.8-7.2范围' },
    temperature: { warnLow: 18, warnHigh: 30, dangerLow: 15, dangerHigh: 35,
      suggestion: '调节温控设备至22-28°C理想范围' },
    dissolvedOxygen: { warn: 6, danger: 4, suggestion: '开启增氧泵、减少鱼只密度、降低水温' }
  },
  MAX_FINE_HISTORY: 600,
  MAX_AGG_HISTORY: 2000,
  AGG_THRESHOLD: 900
};

class AquaponicsSystem {
  constructor() {
    this.simulationTime = 0;
    this.waterVolume = 500;
    this.ammonia = 0.1;
    this.nitrite = 0.05;
    this.nitrate = 10;
    this.ph = 7;
    this.temperature = 24;
    this.dissolvedOxygen = 8;
    this.fishes = [];
    this.plants = [];
    this.alerts = [];
    this.healthScore = 100;
    this.fineHistory = [];
    this.aggHistory = [];
    this.aggWindowCounter = 0;
    this.aggWindow = {
      sum: { ammonia: 0, nitrite: 0, nitrate: 0, ph: 0, temperature: 0, dissolvedOxygen: 0, healthScore: 0 },
      count: 0
    };
    this.alertStats = {
      warning: { ammonia: 0, nitrite: 0, nitrate: 0, ph: 0, temperature: 0, dissolvedOxygen: 0 },
      danger: { ammonia: 0, nitrite: 0, nitrate: 0, ph: 0, temperature: 0, dissolvedOxygen: 0 }
    };
    this.healthScoreHistory = [];
    this.totalWarnings = 0;
    this.totalDangers = 0;
    this.lastAlertTime = {};
    this.nitrosomonas = 5e7;
    this.nitrobacter = 5e7;
    this.autoCare = {
      waterChange: true,
      aeration: true,
      pauseFeed: false,
      replant: true
    };
    this.autoCareStats = {
      waterChangeCount: 0,
      aerationCount: 0,
      pauseFeedCount: 0,
      replantCount: 0
    };
    this.lastAutoCareTime = {
      waterChange: 0,
      aeration: 0,
      pauseFeed: 0
    };
    this.feedPaused = false;
    this.harvestStats = {
      totalHarvests: 0,
      totalYieldKg: 0,
      bySpecies: {}
    };
    this.harvestLog = [];
    this.experiments = [];
    this.bedSlots = 9;
    this.bedPage = 0;
    this.bedExpanded = false;
  }

  tick(dt) {
    this.simulationTime += dt;
    this._updateWaterChemistry(dt);
    this._updateFishes(dt);
    this._updatePlants(dt);
    this._updateHealthScore();
    this._checkAlerts();
    this._runAutoCare(dt);
    this._recordHistory();
  }

  _runAutoCare(dt) {
    const now = this.simulationTime;
    const cooldown = 300;

    if (this.autoCare.waterChange && this.ammonia >= 2 && now - this.lastAutoCareTime.waterChange > cooldown) {
      this.changeWater(30);
      this.autoCareStats.waterChangeCount++;
      this.lastAutoCareTime.waterChange = now;
    }

    if (this.autoCare.aeration && this.dissolvedOxygen <= 5 && now - this.lastAutoCareTime.aeration > 60) {
      this.addAeration();
      this.autoCareStats.aerationCount++;
      this.lastAutoCareTime.aeration = now;
    }

    if (this.autoCare.pauseFeed && now - this.lastAutoCareTime.pauseFeed > cooldown) {
      const inDanger = this.ammonia >= 2 || this.nitrite >= 0.5 || this.dissolvedOxygen <= 4;
      if (inDanger && !this.feedPaused) {
        this.feedPaused = true;
        this.autoCareStats.pauseFeedCount++;
        this.lastAutoCareTime.pauseFeed = now;
      } else if (!inDanger && this.feedPaused) {
        this.feedPaused = false;
      }
    }
  }

  _updateWaterChemistry(dt) {
    const totalAmmonia = this.fishes.reduce((s, f) =>
      s + CONFIG.FISH_SPECIES[f.species].ammoniaProduction * f.size * (f.health / 100), 0);
    this.ammonia += totalAmmonia * dt;

    const tempFactor = this.temperature >= 20 && this.temperature <= 30
      ? 1 - Math.abs(this.temperature - 25) * 0.05
      : 0.3;
    const phFactor = this.ph >= 6.5 && this.ph <= 8
      ? 1 - Math.abs(this.ph - 7.2) * 0.1
      : 0.3;
    const doFactor = this.dissolvedOxygen >= 2
      ? Math.min(this.dissolvedOxygen / 8, 1)
      : 0.1;
    const efficiencyFactor = tempFactor * phFactor * doFactor;

    const ammoniaToNitrite = Math.min(this.ammonia,
      (this.nitrosomonas / 1e8) * 0.05 * efficiencyFactor * dt);
    this.ammonia -= ammoniaToNitrite;
    this.nitrite += ammoniaToNitrite * 0.8;

    const nitriteToNitrate = Math.min(this.nitrite,
      (this.nitrobacter / 1e8) * 0.06 * efficiencyFactor * dt);
    this.nitrite -= nitriteToNitrate;
    this.nitrate += nitriteToNitrate * 0.9;

    const totalNitrateUptake = this.plants.reduce((s, p) =>
      s + CONFIG.PLANT_SPECIES[p.species].nitrateUptake * (1 + p.health / 100) *
        (p.isMature ? 0.3 : 1), 0);
    this.nitrate = Math.max(0, this.nitrate - totalNitrateUptake * dt);

    const denitrate = Math.min(this.nitrate, this.nitrate * 0.0002 * dt);
    this.nitrate -= denitrate;

    if (this.ammonia > 0.1) this.nitrosomonas *= (1 + 0.001 * dt);
    else this.nitrosomonas *= (1 - 0.0001 * dt);
    this.nitrosomonas = Math.max(1e6, Math.min(this.nitrosomonas, 5e8));

    if (this.nitrite > 0.05) this.nitrobacter *= (1 + 0.001 * dt);
    else this.nitrobacter *= (1 - 0.0001 * dt);
    this.nitrobacter = Math.max(1e6, Math.min(this.nitrobacter, 5e8));

    this.dissolvedOxygen += (8.5 - this.dissolvedOxygen) * 0.0005 * dt;
    this.dissolvedOxygen -= (this.fishes.length * 0.0002 + 0.0001) * dt;
    this.dissolvedOxygen = Math.max(0, Math.min(15, this.dissolvedOxygen));
  }

  _updateFishes(dt) {
    for (const fish of this.fishes) {
      fish.age += dt / 86400;
      const cfg = CONFIG.FISH_SPECIES[fish.species];
      fish.size = Math.min(cfg.baseSize * 3, fish.size + cfg.growthRate * dt / 86400);
      let stress = 0;
      if (this.ammonia > 0.5) stress += (this.ammonia - 0.5) * 10;
      if (this.nitrite > 0.1) stress += (this.nitrite - 0.1) * 20;
      if (this.nitrate > 100) stress += (this.nitrate - 100) * 0.1;
      if (this.temperature < cfg.tempMin) stress += (cfg.tempMin - this.temperature) * 5;
      if (this.temperature > cfg.tempMax) stress += (this.temperature - cfg.tempMax) * 5;
      if (this.ph < cfg.phMin) stress += (cfg.phMin - this.ph) * 20;
      if (this.ph > cfg.phMax) stress += (this.ph - cfg.phMax) * 20;
      if (this.dissolvedOxygen < 4) stress += (4 - this.dissolvedOxygen) * 20;
      fish.health = Math.max(0, Math.min(100, fish.health - stress * dt / 3600 + 0.002 * dt));
      fish.activity = Math.max(0.2, Math.min(1, fish.health / 100 + Math.sin(Date.now() / 1000 + fish.id) * 0.1));
    }
  }

  _updatePlants(dt) {
    for (const plant of this.plants) {
      plant.age += dt / 86400;
      const cfg = CONFIG.PLANT_SPECIES[plant.species];
      let envFactor = 1;
      if (this.temperature < cfg.tempMin) envFactor *= 0.5;
      else if (this.temperature > cfg.tempMax) envFactor *= 0.5;
      if (this.ph < cfg.phMin) envFactor *= 0.6;
      else if (this.ph > cfg.phMax) envFactor *= 0.6;
      if (this.nitrate < 5) envFactor *= 0.3;
      const actualGrowth = cfg.growthRate * envFactor * dt / 86400;
      plant.growth = Math.min(100, plant.growth + actualGrowth);
      plant.isMature = plant.growth >= 100;
      let healthChange = 0;
      if (this.nitrate < 3) healthChange -= 5 * dt / 3600;
      else if (this.nitrate > 150) healthChange -= 2 * dt / 3600;
      if (envFactor >= 0.9) healthChange += 0.5 * dt / 3600;
      else if (envFactor < 0.5) healthChange -= 2 * dt / 3600;
      plant.health = Math.max(0, Math.min(100, plant.health + healthChange));
    }
  }

  _updateHealthScore() {
    const ammoniaScore = Math.max(0, 100 - this.ammonia * 40);
    const nitriteScore = Math.max(0, 100 - this.nitrite * 150);
    const nitrateScore = this.nitrate <= 80 ? 100 : Math.max(0, 100 - (this.nitrate - 80) * 1.5);
    const phScore = this.ph >= 6.5 && this.ph <= 7.8 ? 100
      : Math.max(0, 100 - (Math.abs(this.ph - 7) > 0.8 ? Math.abs(this.ph - 7) * 30 : Math.abs(this.ph - 7) * 20));
    const tempScore = this.temperature >= 20 && this.temperature <= 28 ? 100
      : Math.max(0, 100 - Math.abs(this.temperature - 24) * 4);
    const doScore = Math.max(0, 100 - (8 - this.dissolvedOxygen) * 15);
    this.healthScore = ammoniaScore * 0.3 + nitriteScore * 0.2 + nitrateScore * 0.2
      + phScore * 0.1 + tempScore * 0.1 + doScore * 0.1;
  }

  _checkAlerts() {
    const params = [
      { key: 'ammonia', label: '氨氮', val: this.ammonia, thresh: CONFIG.ALERT_THRESHOLDS.ammonia, format: v => v.toFixed(2) + ' mg/L' },
      { key: 'nitrite', label: '亚硝酸盐', val: this.nitrite, thresh: CONFIG.ALERT_THRESHOLDS.nitrite, format: v => v.toFixed(3) + ' mg/L' },
      { key: 'nitrate', label: '硝酸盐', val: this.nitrate, thresh: CONFIG.ALERT_THRESHOLDS.nitrate, format: v => v.toFixed(1) + ' mg/L' },
      { key: 'ph', label: 'pH值', val: this.ph, thresh: CONFIG.ALERT_THRESHOLDS.ph, format: v => v.toFixed(2) },
      { key: 'temperature', label: '温度', val: this.temperature, thresh: CONFIG.ALERT_THRESHOLDS.temperature, format: v => v.toFixed(1) + '°C' },
      { key: 'dissolvedOxygen', label: '溶解氧', val: this.dissolvedOxygen, thresh: CONFIG.ALERT_THRESHOLDS.dissolvedOxygen, format: v => v.toFixed(2) + ' mg/L' }
    ];
    for (const p of params) {
      let level = null;
      if (p.key === 'ph' || p.key === 'temperature') {
        if (p.val < p.thresh.dangerLow || p.val > p.thresh.dangerHigh) level = 'danger';
        else if (p.val < p.thresh.warnLow || p.val > p.thresh.warnHigh) level = 'warning';
      } else {
        if (p.val >= p.thresh.danger) level = 'danger';
        else if (p.val >= p.thresh.warn) level = 'warning';
      }
      if (level) {
        const lastTime = this.lastAlertTime[p.key] || 0;
        if (this.simulationTime - lastTime > 60) {
          this.alerts.unshift({
            id: Date.now() + Math.random(),
            time: this.simulationTime,
            parameter: p.key,
            parameterLabel: p.label,
            level: level,
            value: p.val,
            valueDisplay: p.format(p.val),
            message: `${p.label} 异常 (${p.format(p.val)})`,
            suggestion: p.thresh.suggestion
          });
          this.alerts = this.alerts.slice(0, 50);
          this.lastAlertTime[p.key] = this.simulationTime;
          if (level === 'warning') { this.alertStats.warning[p.key]++; this.totalWarnings++; }
          else { this.alertStats.danger[p.key]++; this.totalDangers++; }
        }
      }
    }
  }

  _recordHistory() {
    const point = {
      time: this.simulationTime,
      ammonia: this.ammonia,
      nitrite: this.nitrite,
      nitrate: this.nitrate,
      ph: this.ph,
      temperature: this.temperature,
      dissolvedOxygen: this.dissolvedOxygen,
      healthScore: this.healthScore
    };
    this.fineHistory.push(point);
    if (this.fineHistory.length > CONFIG.MAX_FINE_HISTORY) this.fineHistory.shift();

    for (const k of ['ammonia','nitrite','nitrate','ph','temperature','dissolvedOxygen','healthScore']) {
      this.aggWindow.sum[k] += point[k];
    }
    this.aggWindow.count++;
    this.aggWindowCounter++;

    const aggWindowSize = Math.max(1, Math.floor(this.simulationTime / CONFIG.AGG_THRESHOLD) + 1);
    if (this.aggWindowCounter >= aggWindowSize) {
      const c = this.aggWindow.count;
      const s = this.aggWindow.sum;
      this.aggHistory.push({
        time: point.time,
        ammonia: s.ammonia / c, nitrite: s.nitrite / c, nitrate: s.nitrate / c,
        ph: s.ph / c, temperature: s.temperature / c,
        dissolvedOxygen: s.dissolvedOxygen / c, healthScore: s.healthScore / c,
        aggregated: true
      });
      this.aggWindow = {
        sum: { ammonia: 0, nitrite: 0, nitrate: 0, ph: 0, temperature: 0, dissolvedOxygen: 0, healthScore: 0 },
        count: 0
      };
      this.aggWindowCounter = 0;
      if (this.aggHistory.length > CONFIG.MAX_AGG_HISTORY) this.aggHistory.shift();
    }

    this.healthScoreHistory.push(this.healthScore);
    if (this.healthScoreHistory.length > 10000) this.healthScoreHistory.shift();
  }

  getFullHistory() {
    if (this.aggHistory.length === 0) return [...this.fineHistory];
    const lastAggTime = this.aggHistory[this.aggHistory.length - 1].time;
    const fineRecent = this.fineHistory.filter(p => p.time > lastAggTime);
    return [...this.aggHistory, ...fineRecent];
  }

  getChartHistory() {
    if (this.aggHistory.length === 0) return [...this.fineHistory];
    const lastAggTime = this.aggHistory[this.aggHistory.length - 1].time;
    const fineRecent = this.fineHistory.filter(p => p.time > lastAggTime);
    const combined = [...this.aggHistory, ...fineRecent];
    return combined.slice(-800);
  }

  feedFish() {
    if (this.feedPaused) return;
    for (const fish of this.fishes) {
      fish.health = Math.min(100, fish.health + 2);
      this.ammonia += 0.015;
    }
    if (this.fishes.length > 0) this.ammonia += this.fishes.length * 0.01;
  }
  changeWater(percent) {
    const factor = 1 - percent / 100;
    this.ammonia *= factor;
    this.nitrite *= factor;
    this.nitrate *= factor;
    this.dissolvedOxygen = this.dissolvedOxygen * factor + 8.5 * (1 - factor);
    this.ph = this.ph * factor + 7 * (1 - factor);
  }
  adjustPH(delta) { this.ph = Math.max(5.5, Math.min(9, this.ph + delta)); }
  adjustTemperature(delta) { this.temperature = Math.max(10, Math.min(40, this.temperature + delta)); }
  addAeration() { this.dissolvedOxygen = Math.min(15, this.dissolvedOxygen + 0.5); }

  addFish(species) {
    this.fishes.push({
      id: Date.now() + Math.random(),
      species, age: 0,
      size: CONFIG.FISH_SPECIES[species].baseSize,
      health: 100, activity: 1,
      x: 0.2 + Math.random() * 0.5, y: 0.2 + Math.random() * 0.5,
      dx: (Math.random() - 0.5) * 0.05, dy: (Math.random() - 0.5) * 0.05
    });
  }

  addPlant(species) {
    this.plants.push({
      id: Date.now() + Math.random(),
      species, age: 0, growth: 0, health: 100, isMature: false,
      slotIndex: this.plants.length % 9
    });
  }

  removeFish(id) { const i = this.fishes.findIndex(f => f.id === id); if (i >= 0) this.fishes.splice(i, 1); }
  removePlant(id) { const i = this.plants.findIndex(p => p.id === id); if (i >= 0) this.plants.splice(i, 1); }

  getAverageFishHealth() {
    return this.fishes.length === 0 ? 0 : this.fishes.reduce((s, f) => s + f.health, 0) / this.fishes.length;
  }
  getAverageActivity() {
    return this.fishes.length === 0 ? 0 : this.fishes.reduce((s, f) => s + f.activity, 0) / this.fishes.length;
  }
  getAveragePlantHealth() {
    return this.plants.length === 0 ? 0 : this.plants.reduce((s, p) => s + p.health, 0) / this.plants.length;
  }
  getAverageHealthScore() {
    if (this.healthScoreHistory.length === 0) return this.healthScore;
    return this.healthScoreHistory.reduce((a, b) => a + b, 0) / this.healthScoreHistory.length;
  }
  getHarvestableCount() { return this.plants.filter(p => p.isMature).length; }
  getTotalAmmoniaProduction() {
    return this.fishes.reduce((s, f) =>
      s + CONFIG.FISH_SPECIES[f.species].ammoniaProduction * f.size * (f.health / 100), 0);
  }
  getTotalNitrateUptake() {
    return this.plants.reduce((s, p) =>
      s + CONFIG.PLANT_SPECIES[p.species].nitrateUptake * (1 + p.health / 100) *
        (p.isMature ? 0.3 : 1), 0);
  }

  generateSuggestions() {
    const suggestions = [];
    if (this.fishes.length === 0) suggestions.push({ type: 'warn', text: '鱼池暂无鱼类，系统无法启动完整氮循环' });
    if (this.plants.length === 0) suggestions.push({ type: 'warn', text: '种植床没有植物，硝酸盐将持续积累' });
    if (this.ammonia >= CONFIG.ALERT_THRESHOLDS.ammonia.warn || this.nitrite >= CONFIG.ALERT_THRESHOLDS.nitrite.warn)
      suggestions.push({ type: 'danger', text: '氮循环异常：建议换水30%并减少喂食' });
    if (this.nitrate >= CONFIG.ALERT_THRESHOLDS.nitrate.warn)
      suggestions.push({ type: 'warn', text: '硝酸盐偏高：建议增加更多植物吸收' });
    if (this.ph < CONFIG.ALERT_THRESHOLDS.ph.warnLow || this.ph > CONFIG.ALERT_THRESHOLDS.ph.warnHigh)
      suggestions.push({ type: 'warn', text: `pH偏离最佳区间 (当前${this.ph.toFixed(2)})，建议调节` });
    if (this.temperature < CONFIG.ALERT_THRESHOLDS.temperature.warnLow || this.temperature > CONFIG.ALERT_THRESHOLDS.temperature.warnHigh)
      suggestions.push({ type: 'warn', text: `温度异常 (当前${this.temperature.toFixed(1)}°C)` });
    if (this.dissolvedOxygen < CONFIG.ALERT_THRESHOLDS.dissolvedOxygen.warn)
      suggestions.push({ type: 'danger', text: `溶解氧不足 (当前${this.dissolvedOxygen.toFixed(2)}mg/L)，请立即增氧` });
    if (this.totalDangers > 0 && this.healthScore < 60)
      suggestions.push({ type: 'danger', text: '系统健康评分过低，建议暂停喂食并做全面水质检测' });
    const harvestable = this.getHarvestableCount();
    if (harvestable > 0) suggestions.push({ type: 'good', text: `有 ${harvestable} 株植物已成熟，可考虑采收` });
    if (this.fishes.length > 0 && this.plants.length > 0 && this.healthScore > 85)
      suggestions.push({ type: 'good', text: '系统状态良好，氮循环稳定运行' });
    if (this.fishes.length > 0 && this.getAverageFishHealth() < 80)
      suggestions.push({ type: 'warn', text: `鱼类平均健康较低 (${this.getAverageFishHealth().toFixed(1)}%)，请检查水质` });
    if (this.plants.length > 0 && this.getAveragePlantHealth() < 70)
      suggestions.push({ type: 'warn', text: `植物平均健康较低 (${this.getAveragePlantHealth().toFixed(1)}%)，请检查pH和营养` });
    if (suggestions.length === 0) suggestions.push({ type: 'good', text: '系统运行正常，继续保持' });
    return suggestions;
  }

  exportCSV() {
    const full = this.getFullHistory();
    let data = full;
    const maxRows = 20000;
    if (full.length > maxRows) {
      const sampled = [];
      sampled.push(full[0]);
      const step = (full.length - 2) / (maxRows - 2);
      for (let i = 1; i < maxRows - 1; i++) {
        const idx = Math.floor(i * step) + 1;
        if (idx < full.length - 1) sampled.push(full[idx]);
      }
      sampled.push(full[full.length - 1]);
      data = sampled;
    }
    const fmtTime = t => {
      const d = Math.floor(t / 86400);
      const h = Math.floor((t % 86400) / 3600);
      const m = Math.floor((t % 3600) / 60);
      const s = Math.floor(t % 60);
      return `${d}天${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    };
    const fmtISO = t => {
      const d = new Date(2025, 0, 1);
      d.setSeconds(d.getSeconds() + t);
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    };
    let csv = '\uFEFF运行时间(天),运行秒数,ISO时间戳,氨氮(mg/L),亚硝酸盐(mg/L),硝酸盐(mg/L),pH值,温度(°C),溶解氧(mg/L),健康评分\n';
    for (const p of data) {
      const days = (p.time / 86400).toFixed(4);
      csv += `${days},${p.time.toFixed(0)},${fmtISO(p.time)},${p.ammonia.toFixed(4)},${p.nitrite.toFixed(4)},${p.nitrate.toFixed(2)},${p.ph.toFixed(3)},${p.temperature.toFixed(2)},${p.dissolvedOxygen.toFixed(3)},${p.healthScore.toFixed(1)}\n`;
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    a.href = url;
    a.download = `aquaponics_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return data.length;
  }

  harvestPlant(plantId) {
    const idx = this.plants.findIndex(p => p.id === plantId);
    if (idx < 0) return null;
    const plant = this.plants[idx];
    if (!plant.isMature) return null;
    const cfg = CONFIG.PLANT_SPECIES[plant.species];
    const yieldKg = cfg.daysToMature <= 30 ? 0.2 + Math.random() * 0.15
      : cfg.daysToMature <= 50 ? 0.3 + Math.random() * 0.2
      : 0.5 + Math.random() * 0.5;
    const record = {
      id: Date.now() + Math.random(),
      time: this.simulationTime,
      species: plant.species,
      speciesName: cfg.name,
      yieldKg: parseFloat(yieldKg.toFixed(2)),
      health: plant.health
    };
    this.harvestStats.totalHarvests++;
    this.harvestStats.totalYieldKg += yieldKg;
    if (!this.harvestStats.bySpecies[plant.species]) {
      this.harvestStats.bySpecies[plant.species] = { count: 0, yieldKg: 0 };
    }
    this.harvestStats.bySpecies[plant.species].count++;
    this.harvestStats.bySpecies[plant.species].yieldKg += yieldKg;
    this.harvestLog.unshift(record);
    this.harvestLog = this.harvestLog.slice(0, 50);
    this.plants.splice(idx, 1);
    if (this.autoCare.replant) {
      this.addPlant(plant.species);
      this.autoCareStats.replantCount++;
    }
    return record;
  }

  harvestAllMature() {
    const mature = this.plants.filter(p => p.isMature).map(p => p.id);
    const results = [];
    for (const id of mature) {
      const r = this.harvestPlant(id);
      if (r) results.push(r);
    }
    return results;
  }

  saveExperiment(name) {
    const exp = {
      id: Date.now() + Math.random(),
      name: name || `方案 ${this.experiments.length + 1}`,
      createdAt: this.simulationTime,
      createdAtLabel: this._formatTime(this.simulationTime),
      config: {
        ph: this.ph,
        temperature: this.temperature,
        fishes: this.fishes.map(f => ({ species: f.species, count: 1 })),
        plants: this.plants.map(p => ({ species: p.species, count: 1 })),
        autoCare: { ...this.autoCare }
      },
      snapshot: {
        simulationTime: this.simulationTime,
        healthScore: this.healthScore,
        avgHealthScore: this.getAverageHealthScore(),
        totalWarnings: this.totalWarnings,
        totalDangers: this.totalDangers,
        harvestStats: JSON.parse(JSON.stringify(this.harvestStats)),
        fishCount: this.fishes.length,
        plantCount: this.plants.length,
        harvestableCount: this.getHarvestableCount()
      },
      metrics: this.getSchemeMetrics()
    };
    const fishCount = {};
    for (const f of this.fishes) fishCount[f.species] = (fishCount[f.species] || 0) + 1;
    exp.config.fishSummary = Object.entries(fishCount).map(([k, v]) =>
      `${CONFIG.FISH_SPECIES[k].name}×${v}`).join('、') || '无';
    const plantCount = {};
    for (const p of this.plants) plantCount[p.species] = (plantCount[p.species] || 0) + 1;
    exp.config.plantSummary = Object.entries(plantCount).map(([k, v]) =>
      `${CONFIG.PLANT_SPECIES[k].name}×${v}`).join('、') || '无';
    this.experiments.push(exp);
    return exp;
  }

  duplicateExperiment(id) {
    const exp = this.experiments.find(e => e.id === id);
    if (!exp) return null;
    const copy = JSON.parse(JSON.stringify(exp));
    copy.id = Date.now() + Math.random();
    copy.name = exp.name + ' (副本)';
    copy.createdAt = this.simulationTime;
    copy.createdAtLabel = this._formatTime(this.simulationTime);
    copy.snapshot = {
      simulationTime: this.simulationTime,
      healthScore: this.healthScore,
      avgHealthScore: this.getAverageHealthScore(),
      totalWarnings: this.totalWarnings,
      totalDangers: this.totalDangers,
      harvestStats: JSON.parse(JSON.stringify(this.harvestStats)),
      fishCount: this.fishes.length,
      plantCount: this.plants.length,
      harvestableCount: this.getHarvestableCount()
    };
    copy.metrics = this.getSchemeMetrics();
    this.experiments.push(copy);
    return copy;
  }

  loadExperiment(id) {
    const exp = this.experiments.find(e => e.id === id);
    if (!exp) return false;
    this.ph = exp.config.ph;
    this.temperature = exp.config.temperature;
    this.autoCare = { ...exp.config.autoCare };
    this.fishes = [];
    for (const f of exp.config.fishes) this.addFish(f.species);
    this.plants = [];
    for (const p of exp.config.plants) this.addPlant(p.species);
    return true;
  }

  deleteExperiment(id) {
    const idx = this.experiments.findIndex(e => e.id === id);
    if (idx >= 0) this.experiments.splice(idx, 1);
    return idx >= 0;
  }

  getSchemeMetrics() {
    return {
      avgHealthScore: this.getAverageHealthScore(),
      currentHealthScore: this.healthScore,
      totalWarnings: this.totalWarnings,
      totalDangers: this.totalDangers,
      totalHarvests: this.harvestStats.totalHarvests,
      totalYieldKg: this.harvestStats.totalYieldKg,
      stability: Math.max(0, 100 - this.totalDangers * 5 - this.totalWarnings * 2),
      runTime: this.simulationTime
    };
  }

  compareExperiments(ids) {
    const exps = ids ? this.experiments.filter(e => ids.includes(e.id)) : this.experiments;
    if (exps.length < 2) return null;
    return exps.map(e => ({
      id: e.id,
      name: e.name,
      createdAtLabel: e.createdAtLabel,
      avgHealthScore: e.snapshot.avgHealthScore,
      totalWarnings: e.snapshot.totalWarnings,
      totalDangers: e.snapshot.totalDangers,
      totalHarvests: e.snapshot.harvestStats.totalHarvests,
      totalYieldKg: e.snapshot.harvestStats.totalYieldKg,
      fishCount: e.snapshot.fishCount,
      plantCount: e.snapshot.plantCount,
      stability: Math.max(0, 100 - e.snapshot.totalDangers * 5 - e.snapshot.totalWarnings * 2)
    }));
  }

  _formatTime(t) {
    const d = Math.floor(t / 86400);
    const h = Math.floor((t % 86400) / 3600);
    const m = Math.floor((t % 3600) / 60);
    if (d > 0) return `${d}天${h}h${m}m`;
    if (h > 0) return `${h}h${m}m`;
    return `${m}分钟`;
  }

  setBedExpanded(expanded) {
    this.bedExpanded = expanded;
    this.bedSlots = expanded ? 16 : 9;
  }

  getBedPageCount() {
    return Math.max(1, Math.ceil(this.plants.length / this.bedSlots));
  }

  getCurrentPagePlants() {
    const start = this.bedPage * this.bedSlots;
    return this.plants.slice(start, start + this.bedSlots);
  }
}

const CHART_CONFIG = {
  ammonia: { max: 5, unit: 'mg/L', label: '氨氮', color: '#e74c3c' },
  nitrite: { max: 2, unit: 'mg/L', label: '亚硝酸盐', color: '#f39c12' },
  nitrate: { max: 200, unit: 'mg/L', label: '硝酸盐', color: '#2ecc71' }
};

class ChartRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = window.devicePixelRatio || 1;
    this.mode = 'combined';
    this.visibleParams = new Set(['ammonia', 'nitrite', 'nitrate']);
    this.hoverIndex = -1;
    this._resize();
    window.addEventListener('resize', () => this._resize());
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * this.dpr;
    this.canvas.height = rect.height * this.dpr;
    this.ctx.scale(this.dpr, this.dpr);
    this.width = rect.width;
    this.height = rect.height;
    this.padding = { top: 15, right: 15, bottom: 25, left: 45 };
    this.chartW = this.width - this.padding.left - this.padding.right;
    this.chartH = this.height - this.padding.top - this.padding.bottom;
  }

  setMode(mode) {
    this.mode = mode;
    if (mode !== 'combined') this.visibleParams = new Set([mode]);
  }

  toggleParam(p) {
    if (this.visibleParams.has(p)) this.visibleParams.delete(p);
    else this.visibleParams.add(p);
  }

  findHoverIndex(x, history) {
    if (!history || history.length < 2) return -1;
    const px = x - this.padding.left;
    if (px < 0 || px > this.chartW) return -1;
    const idx = Math.round((px / this.chartW) * (history.length - 1));
    return Math.max(0, Math.min(history.length - 1, idx));
  }

  _getVal(p, pt) {
    if (p === 'ammonia') return pt.ammonia;
    if (p === 'nitrite') return pt.nitrite;
    if (p === 'nitrate') return pt.nitrate;
    return 0;
  }

  _getMax(param, history) {
    if (this.mode === 'combined') return CHART_CONFIG[param].max;
    const vals = history.map(p => this._getVal(param, p));
    return Math.max(...vals, CHART_CONFIG[param].max * 0.2) * 1.2;
  }

  _formatTime(t) {
    const d = Math.floor(t / 86400);
    const h = Math.floor((t % 86400) / 3600);
    const m = Math.floor((t % 3600) / 60);
    if (d > 0) return `${d}天${h}h`;
    if (h > 0) return `${h}:${String(m).padStart(2,'0')}`;
    return `${m}分钟`;
  }

  render(history, currentValues) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.strokeStyle = 'rgba(61, 90, 128, 0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (let i = 0; i <= 4; i++) {
      const y = this.padding.top + (this.chartH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(this.padding.left, y);
      ctx.lineTo(this.width - this.padding.right, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    if (!history || history.length < 2) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px Space Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('正在收集数据...', this.width / 2, this.height / 2);
      return;
    }

    const len = history.length;

    if (this.mode === 'combined') {
      for (const p of Array.from(this.visibleParams)) {
        this._drawLine(ctx, history, p, this._getMax(p, history), 0.9);
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.font = '10px Space Mono, monospace';
      ctx.textAlign = 'right';
      for (let i = 0; i <= 4; i++) {
        const y = this.padding.top + this.chartH * (1 - i / 4);
        ctx.fillText((CHART_CONFIG.ammonia.max * i / 4).toFixed(1), this.padding.left - 5, y + 4);
      }
    } else {
      const p = this.mode;
      const maxV = this._getMax(p, history);
      this._drawLine(ctx, history, p, maxV, 1);
      ctx.fillStyle = CHART_CONFIG[p].color;
      ctx.font = 'bold 10px Space Mono, monospace';
      ctx.textAlign = 'right';
      for (let i = 0; i <= 4; i++) {
        const y = this.padding.top + this.chartH * (1 - i / 4);
        ctx.fillText((maxV * i / 4).toFixed(2), this.padding.left - 5, y + 4);
      }
    }

    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.font = '10px Space Mono, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
      const idx = Math.min(len - 1, Math.floor((i / 4) * (len - 1)));
      const x = this.padding.left + this.chartW * i / 4;
      ctx.fillText(this._formatTime(history[idx].time), x, this.height - 5);
    }

    if (this.hoverIndex >= 0 && this.hoverIndex < len) {
      const point = history[this.hoverIndex];
      const px = this.padding.left + (this.hoverIndex / (len - 1)) * this.chartW;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(px, this.padding.top);
      ctx.lineTo(px, this.height - this.padding.bottom);
      ctx.stroke();
      ctx.setLineDash([]);

      const drawList = this.mode === 'combined' ? Array.from(this.visibleParams) : [this.mode];
      for (const p of drawList) {
        const maxV = this._getMax(p, history);
        const val = this._getVal(p, point);
        const py = this.padding.top + this.chartH * (1 - Math.min(val / maxV, 1));
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fillStyle = CHART_CONFIG[p].color;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    if (currentValues) {
      const drawList = this.mode === 'combined' ? Array.from(this.visibleParams) : [this.mode];
      for (const p of drawList) {
        const maxV = this._getMax(p, history);
        const val = currentValues[p];
        const py = this.padding.top + this.chartH * (1 - Math.min(val / maxV, 1));
        const px = this.width - this.padding.right;
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fillStyle = CHART_CONFIG[p].color;
        ctx.fill();
      }
    }
  }

  _drawLine(ctx, history, param, maxV, alpha) {
    const len = history.length;
    ctx.beginPath();
    ctx.strokeStyle = CHART_CONFIG[param].color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2;
    for (let i = 0; i < len; i++) {
      const val = this._getVal(param, history[i]);
      const x = this.padding.left + (i / (len - 1)) * this.chartW;
      const y = this.padding.top + this.chartH * (1 - Math.min(val / maxV, 1));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.globalAlpha = alpha * 0.15;
    const lastY = this.padding.top + this.chartH;
    ctx.lineTo(this.padding.left + this.chartW, lastY);
    ctx.lineTo(this.padding.left, lastY);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, this.padding.top, 0, lastY);
    grad.addColorStop(0, CHART_CONFIG[param].color + '80');
    grad.addColorStop(1, CHART_CONFIG[param].color + '00');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

class UIManager {
  constructor(system) {
    this.system = system;
    this.canvas = document.getElementById('waterChart');
    this.chart = new ChartRenderer(this.canvas);
    this.tooltip = document.getElementById('chartTooltip');
    this.tooltipTime = document.getElementById('tooltipTime');
    this.tooltipAmmoniaVal = document.getElementById('tooltipAmmoniaVal');
    this.tooltipNitriteVal = document.getElementById('tooltipNitriteVal');
    this.tooltipNitrateVal = document.getElementById('tooltipNitrateVal');
    this.cvAmmonia = document.getElementById('cvAmmonia');
    this.cvNitrite = document.getElementById('cvNitrite');
    this.cvNitrate = document.getElementById('cvNitrate');
    this.systemTimeEl = document.getElementById('systemTime');
    this.healthScoreEl = document.getElementById('healthScore');
    this.healthRing = document.getElementById('healthRing');
    this.fishesContainer = document.getElementById('fishesContainer');
    this.plantsContainer = document.getElementById('plantsContainer');
    this.filterStatusEl = document.getElementById('filterStatus');
    this.phValue = document.getElementById('phValue');
    this.tempValue = document.getElementById('tempValue');
    this.doValue = document.getElementById('doValue');
    this.volumeValue = document.getElementById('volumeValue');
    this.fishCount = document.getElementById('fishCount');
    this.fishAvgHealth = document.getElementById('fishAvgHealth');
    this.fishAvgActivity = document.getElementById('fishAvgActivity');
    this.fishAmmoniaRate = document.getElementById('fishAmmoniaRate');
    this.plantCount = document.getElementById('plantCount');
    this.plantAvgHealth = document.getElementById('plantAvgHealth');
    this.plantHarvestable = document.getElementById('plantHarvestable');
    this.plantNitrateRate = document.getElementById('plantNitrateRate');
    this.plantProgressList = document.getElementById('plantProgressList');
    this.warningCount = document.getElementById('warningCount');
    this.dangerCount = document.getElementById('dangerCount');
    this.avgHealthScore = document.getElementById('avgHealthScore');
    this.runDuration = document.getElementById('runDuration');
    this.alertBreakdown = document.getElementById('alertBreakdown');
    this.suggestionList = document.getElementById('suggestionList');
    this.fishList = document.getElementById('fishList');
    this.plantList = document.getElementById('plantList');
    this.alertsList = document.getElementById('alertsList');
    this.totalHarvests = document.getElementById('totalHarvests');
    this.totalYield = document.getElementById('totalYield');
    this.harvestLog = document.getElementById('harvestLog');
    this.autoWaterCount = document.getElementById('autoWaterCount');
    this.autoAerationCount = document.getElementById('autoAerationCount');
    this.pauseFeedCount = document.getElementById('pauseFeedCount');
    this.autoReplantCount = document.getElementById('autoReplantCount');
    this.experimentList = document.getElementById('experimentList');
    this.experimentCompare = document.getElementById('experimentCompare');
    this.compareTable = document.getElementById('compareTable');
    this.schemeMetrics = document.getElementById('schemeMetrics');
    this.bedPrevPage = document.getElementById('bedPrevPage');
    this.bedNextPage = document.getElementById('bedNextPage');
    this.bedPageInfo = document.getElementById('bedPageInfo');
    this.bedExpandBtn = document.getElementById('bedExpandBtn');
    this._bindEvents();
    if (this.healthRing) {
      this.healthRing.style.strokeDasharray = '314';
      this.healthRing.style.strokeDashoffset = '314';
    }
  }

  _bindEvents() {
    document.getElementById('btnFeed').addEventListener('click', () => this.system.feedFish());
    document.getElementById('btnWaterChange').addEventListener('click', () => this.system.changeWater(30));
    document.getElementById('btnOxygen').addEventListener('click', () => this.system.addAeration());
    document.getElementById('exportBtn').addEventListener('click', () => {
      const rows = this.system.exportCSV();
      this._flash(`已导出 ${rows} 条数据到CSV`);
    });

    const phSlider = document.getElementById('phSlider');
    const phSliderValue = document.getElementById('phSliderValue');
    phSlider.addEventListener('input', (e) => {
      const target = parseFloat(e.target.value);
      const current = this.system.ph;
      this.system.adjustPH(target - current);
      phSliderValue.textContent = target.toFixed(1);
    });

    const tempSlider = document.getElementById('tempSlider');
    const tempSliderValue = document.getElementById('tempSliderValue');
    tempSlider.addEventListener('input', (e) => {
      const target = parseFloat(e.target.value);
      const current = this.system.temperature;
      this.system.adjustTemperature(target - current);
      tempSliderValue.textContent = target.toFixed(0);
    });

    document.getElementById('fishSelect').addEventListener('change', (e) => {
      if (e.target.value) { this.system.addFish(e.target.value); e.target.value = ''; }
    });
    document.getElementById('plantSelect').addEventListener('change', (e) => {
      if (e.target.value) { this.system.addPlant(e.target.value); e.target.value = ''; }
    });
    document.getElementById('addFishBtn').addEventListener('click', () => {
      const sel = document.getElementById('fishSelect');
      if (sel.value) { this.system.addFish(sel.value); sel.value = ''; }
    });
    document.getElementById('addPlantBtn').addEventListener('click', () => {
      const sel = document.getElementById('plantSelect');
      if (sel.value) { this.system.addPlant(sel.value); sel.value = ''; }
    });

    const speedSlider = document.getElementById('speedSlider');
    const speedValue = document.getElementById('speedValue');
    speedSlider.addEventListener('input', (e) => {
      const v = parseInt(e.target.value);
      speedSlider.dataset.speed = v;
      speedValue.textContent = v + 'x';
    });
    speedSlider.dataset.speed = speedSlider.value;

    const pauseBtn = document.getElementById('pauseBtn');
    const pauseIcon = document.getElementById('pauseIcon');
    const pauseText = document.getElementById('pauseText');
    pauseBtn.addEventListener('click', () => {
      const paused = pauseBtn.classList.toggle('paused');
      speedSlider.dataset.paused = paused ? '1' : '';
      if (paused) { pauseIcon.textContent = '▶'; pauseText.textContent = '继续'; }
      else { pauseIcon.textContent = '⏸️'; pauseText.textContent = '暂停'; }
    });

    document.getElementById('resetBtn').addEventListener('click', () => {
      if (confirm('确定要重置整个模拟系统吗？所有数据将丢失。')) location.reload();
    });

    document.getElementById('clearAlerts').addEventListener('click', () => {
      this.system.alerts = [];
      this._updateAlerts();
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab' + (btn.dataset.tab === 'fish' ? 'Fish' : 'Plant')).classList.add('active');
      });
    });

    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        this.chart.setMode(mode);
        document.querySelectorAll('.legend-toggle').forEach(l => {
          if (mode === 'combined') {
            l.classList.toggle('active', this.chart.visibleParams.has(l.dataset.param));
          } else {
            l.classList.toggle('active', l.dataset.param === mode);
          }
        });
      });
    });

    document.querySelectorAll('.legend-toggle').forEach(el => {
      el.addEventListener('click', () => {
        const param = el.dataset.param;
        this.chart.toggleParam(param);
        el.classList.toggle('active');
        if (this.chart.mode !== 'combined') {
          document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
          document.querySelector('[data-mode="combined"]').classList.add('active');
          this.chart.mode = 'combined';
        }
      });
    });

    const chartContainer = document.querySelector('.chart-container');
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const history = this.system.getChartHistory();
      const idx = this.chart.findHoverIndex(x, history);
      this.chart.hoverIndex = idx;
      if (idx >= 0 && history[idx]) this._showTooltip(history[idx], e.clientX, e.clientY, chartContainer);
      else this.tooltip.style.display = 'none';
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.chart.hoverIndex = -1;
      this.tooltip.style.display = 'none';
    });

    document.getElementById('autoWaterChange').addEventListener('change', (e) => {
      this.system.autoCare.waterChange = e.target.checked;
    });
    document.getElementById('autoAeration').addEventListener('change', (e) => {
      this.system.autoCare.aeration = e.target.checked;
    });
    document.getElementById('autoPauseFeed').addEventListener('change', (e) => {
      this.system.autoCare.pauseFeed = e.target.checked;
    });
    document.getElementById('autoReplant').addEventListener('change', (e) => {
      this.system.autoCare.replant = e.target.checked;
    });

    document.getElementById('btnSaveExperiment').addEventListener('click', () => {
      let name = null;
      try { name = prompt('请输入方案名称：', `方案 ${this.system.experiments.length + 1}`); }
      catch (e) { name = `方案 ${this.system.experiments.length + 1}`; }
      if (name === null || name === '') name = `方案 ${this.system.experiments.length + 1}`;
      this.system.saveExperiment(name);
      this._updateExperiments();
      this._flash('方案已保存');
    });

    document.getElementById('btnCompareExperiments').addEventListener('click', () => {
      this._renderCompare();
    });

    if (this.bedPrevPage) {
      this.bedPrevPage.addEventListener('click', () => {
        if (this.system.bedPage > 0) {
          this.system.bedPage--;
          this._updateBedPagination();
        }
      });
    }
    if (this.bedNextPage) {
      this.bedNextPage.addEventListener('click', () => {
        if (this.system.bedPage < this.system.getBedPageCount() - 1) {
          this.system.bedPage++;
          this._updateBedPagination();
        }
      });
    }
    if (this.bedExpandBtn) {
      this.bedExpandBtn.addEventListener('click', () => {
        const expanded = !this.system.bedExpanded;
        this.system.setBedExpanded(expanded);
        this.system.bedPage = 0;
        this.plantsContainer.classList.toggle('expanded', expanded);
        this.bedExpandBtn.textContent = expanded ? '◀ 收起' : '➕扩展';
        this._updateBedPagination();
      });
    }
  }

  _showTooltip(point, cx, cy, container) {
    const fmt = t => {
      const d = Math.floor(t / 86400);
      const h = Math.floor((t % 86400) / 3600);
      const m = Math.floor((t % 3600) / 60);
      const s = Math.floor(t % 60);
      return d > 0 ? `第${d}天 ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${h}h ${m}m ${s}s`;
    };
    this.tooltipTime.textContent = fmt(point.time);
    this.tooltipAmmoniaVal.textContent = point.ammonia.toFixed(3);
    this.tooltipNitriteVal.textContent = point.nitrite.toFixed(3);
    this.tooltipNitrateVal.textContent = point.nitrate.toFixed(2);
    const rect = container.getBoundingClientRect();
    const tipRect = this.tooltip.getBoundingClientRect();
    let left = cx - rect.left + 12;
    let top = cy - rect.top + 12;
    if (left + tipRect.width > rect.width) left = cx - rect.left - tipRect.width - 12;
    if (top + tipRect.height > rect.height) top = cy - rect.top - tipRect.height - 12;
    this.tooltip.style.left = left + 'px';
    this.tooltip.style.top = top + 'px';
    this.tooltip.style.display = 'block';
  }

  _flash(msg) {
    const el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:rgba(10,22,40,0.95);border:1px solid #2dd4bf;color:#2dd4bf;padding:10px 20px;border-radius:8px;font-family:Space Mono,monospace;font-size:13px;z-index:9999;box-shadow:0 4px 20px rgba(0,0,0,0.3);animation:flash 2s ease-out forwards;';
    const st = document.createElement('style');
    st.textContent = '@keyframes flash{0%{opacity:0;transform:translateX(-50%) translateY(-10px)}15%{opacity:1;transform:translateX(-50%) translateY(0)}85%{opacity:1}100%{opacity:0;transform:translateX(-50%) translateY(-10px)}}';
    document.head.appendChild(st);
    document.body.appendChild(el);
    setTimeout(() => { el.remove(); st.remove(); }, 2000);
  }

  updateDashboard() {
    const s = this.system;
    const fmt = t => {
      const d = Math.floor(t / 86400);
      const h = Math.floor((t % 86400) / 3600);
      const m = Math.floor((t % 3600) / 60);
      const sec = Math.floor(t % 60);
      return d > 0 ? `${d}天${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`
        : `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
    };
    this.systemTimeEl.textContent = '模拟时间: ' + fmt(s.simulationTime);
    this.healthScoreEl.textContent = s.healthScore.toFixed(1);
    this.healthScoreEl.className = 'health-score-value ' + (s.healthScore >= 80 ? 'good' : s.healthScore >= 50 ? 'medium' : 'poor');
    if (this.healthRing) {
      const offset = 314 * (1 - s.healthScore / 100);
      this.healthRing.style.strokeDashoffset = offset;
    }

    this.phValue.textContent = s.ph.toFixed(2);
    this.tempValue.textContent = s.temperature.toFixed(1);
    this.doValue.textContent = s.dissolvedOxygen.toFixed(2);
    this.volumeValue.textContent = s.waterVolume;

    this._setParamStatus('phStatus', s.ph, 6.5, 7.8, 6, 8.5, true);
    this._setParamStatus('tempStatus', s.temperature, 18, 30, 15, 35, true);
    this._setParamStatus('doStatus', s.dissolvedOxygen, 6, 4, 0, 100, false);

    this.cvAmmonia.textContent = s.ammonia.toFixed(3);
    this.cvNitrite.textContent = s.nitrite.toFixed(3);
    this.cvNitrate.textContent = s.nitrate.toFixed(2);

    if (s.nitrosomonas > 1e7 && s.nitrobacter > 1e7) {
      this.filterStatusEl.textContent = '运作中';
      this.filterStatusEl.className = 'filter-status normal';
    } else {
      this.filterStatusEl.textContent = '培养中';
      this.filterStatusEl.className = 'filter-status warning';
    }

    this._updateFishList();
    this._updatePlantList();
    this._updateVisualOrganisms();
    this._updateAlerts();
    this._updateChart();
  }

  _setParamStatus(id, v, warnLowOrWarn, warnHighOrDanger, dangerLow, dangerHigh, isRange) {
    const el = document.getElementById(id);
    if (!el) return;
    let level;
    if (isRange) {
      if (v < dangerLow || v > dangerHigh) level = 'danger';
      else if (v < warnLowOrWarn || v > warnHighOrDanger) level = 'warning';
      else level = 'normal';
    } else {
      if (v <= warnHighOrDanger) level = 'danger';
      else if (v <= warnLowOrWarn) level = 'warning';
      else level = 'normal';
    }
    el.className = 'sensor-status ' + level;
    el.textContent = level === 'normal' ? '正常' : level === 'warning' ? '警告' : '危险';
  }

  _updateFishList() {
    const list = this.fishList;
    list.innerHTML = '';
    if (this.system.fishes.length === 0) {
      list.innerHTML = '<div class="empty-state">暂无鱼类，点击上方添加</div>';
      return;
    }
    for (const fish of this.system.fishes) {
      const cfg = CONFIG.FISH_SPECIES[fish.species];
      const hc = fish.health >= 80 ? 'good' : fish.health >= 50 ? 'medium' : 'poor';
      const div = document.createElement('div');
      div.className = 'organism-item';
      div.innerHTML = `<div class="organism-header"><span class="organism-emoji">${cfg.emoji}</span><span class="organism-name">${cfg.name}</span><button class="organism-remove" data-fish="${fish.id}">✕</button></div><div class="organism-stats"><div><span>健康</span><span class="${hc}">${fish.health.toFixed(0)}%</span></div><div><span>活跃</span><span>${(fish.activity * 100).toFixed(0)}%</span></div><div><span>大小</span><span>${fish.size.toFixed(1)}cm</span></div></div>`;
      list.appendChild(div);
    }
    list.querySelectorAll('[data-fish]').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); this.system.removeFish(parseFloat(btn.dataset.fish)); });
    });
  }

  _updatePlantList() {
    const list = this.plantList;
    list.innerHTML = '';
    if (this.system.plants.length === 0) {
      list.innerHTML = '<div class="empty-state">暂无植物，点击上方添加</div>';
      return;
    }
    const harvestable = this.system.plants.filter(p => p.isMature);
    if (harvestable.length > 1) {
      const btn = document.createElement('div');
      btn.style.cssText = 'padding:6px 10px;margin-bottom:8px;background:rgba(241,196,15,0.1);border:1px solid rgba(241,196,15,0.3);border-radius:6px;text-align:center;cursor:pointer;font-size:11px;color:var(--accent-yellow);font-weight:600;';
      btn.textContent = `🌟 一键采收全部 (${harvestable.length}株)`;
      btn.addEventListener('click', () => {
        const results = this.system.harvestAllMature();
        this._flash(`已采收 ${results.length} 株植物`);
      });
      list.appendChild(btn);
    }
    for (const plant of this.system.plants) {
      const cfg = CONFIG.PLANT_SPECIES[plant.species];
      const hc = plant.health >= 80 ? 'good' : plant.health >= 50 ? 'medium' : 'poor';
      const div = document.createElement('div');
      div.className = 'organism-item' + (plant.isMature ? ' harvestable' : '');
      div.innerHTML = `<div class="organism-header"><span class="organism-emoji">${cfg.emoji}</span><span class="organism-name">${cfg.name}${plant.isMature ? '<span class="harvest-badge">🌟 可收获</span>' : ''}</span><button class="organism-remove" data-plant="${plant.id}">✕</button></div><div class="organism-stats"><div><span>健康</span><span class="${hc}">${plant.health.toFixed(0)}%</span></div><div><span>生长</span><span>${plant.growth.toFixed(0)}%</span></div><div><span>成熟</span><span>${plant.isMature ? '是' : cfg.daysToMature + '天'}</span></div></div>${plant.isMature ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(241,196,15,0.2);display:flex;justify-content:space-between;align-items:center;"><span style="font-size:10px;color:var(--accent-yellow);">✨ 已成熟，可以采收</span><button class="harvest-btn" data-harvest="${plant.id}">采收</button></div>` : ''}`;
      list.appendChild(div);
    }
    list.querySelectorAll('[data-plant]').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); this.system.removePlant(parseFloat(btn.dataset.plant)); });
    });
    list.querySelectorAll('[data-harvest]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = this.system.harvestPlant(parseFloat(btn.dataset.harvest));
        if (r) this._flash(`采收 ${r.speciesName} ${r.yieldKg}kg`);
      });
    });
  }

  _updateVisualOrganisms() {
    const fishesContainer = this.fishesContainer;
    const plantsContainer = this.plantsContainer;

    fishesContainer.innerHTML = '';
    for (const fish of this.system.fishes) {
      fish.x += fish.dx * fish.activity;
      fish.y += fish.dy * fish.activity;
      if (fish.x < 0.05 || fish.x > 0.9) fish.dx *= -1;
      if (fish.y < 0.1 || fish.y > 0.8) fish.dy *= -1;
      if (Math.random() < 0.005) { fish.dx = (Math.random() - 0.5) * 0.03; fish.dy = (Math.random() - 0.5) * 0.03; }
      const cfg = CONFIG.FISH_SPECIES[fish.species];
      const el = document.createElement('div');
      el.className = 'visual-fish' + (fish.health < 50 ? ' sick' : '');
      el.textContent = cfg.emoji;
      el.style.left = (fish.x * 100) + '%';
      el.style.top = (fish.y * 100) + '%';
      el.style.fontSize = (16 + fish.size) + 'px';
      el.style.opacity = 0.5 + fish.health / 200;
      el.style.transform = fish.dx < 0 ? 'scaleX(-1)' : 'scaleX(1)';
      fishesContainer.appendChild(el);
    }

    this._updateBedPagination();
    plantsContainer.innerHTML = '';
    const slots = this.system.bedSlots;
    const cols = this.system.bedExpanded ? 4 : 3;
    const pagePlants = this.system.getCurrentPagePlants();

    for (let i = 0; i < slots; i++) {
      const slot = document.createElement('div');
      slot.className = 'plant-slot';
      plantsContainer.appendChild(slot);
    }

    for (let i = 0; i < pagePlants.length; i++) {
      const plant = pagePlants[i];
      const cfg = CONFIG.PLANT_SPECIES[plant.species];
      const slot = plantsContainer.children[i];
      if (slot) {
        slot.className = 'plant-slot has-plant' + (plant.isMature ? ' harvestable' : '');
        slot.innerHTML = `<span style="font-size:${18 + plant.growth / 8}px;opacity:${0.5 + plant.health / 200};${plant.isMature ? 'filter:drop-shadow(0 0 8px #f1c40f);' : ''}">${cfg.emoji}${plant.isMature ? '<span class="harvest-icon">🌟</span>' : ''}</span><div class="plant-growth-bar"><div class="plant-growth-fill" style="width:${plant.growth}%"></div></div>`;
        if (plant.isMature) {
          slot.style.cursor = 'pointer';
          slot.title = '点击采收';
          slot.addEventListener('click', () => {
            const r = this.system.harvestPlant(plant.id);
            if (r) this._flash(`采收 ${r.speciesName} ${r.yieldKg}kg`);
          });
        }
      }
    }
  }

  _updateBedPagination() {
    if (!this.bedPageInfo) return;
    const total = this.system.getBedPageCount();
    this.system.bedPage = Math.min(this.system.bedPage, total - 1);
    this.bedPageInfo.textContent = `${this.system.bedPage + 1}/${total}`;
    if (this.bedPrevPage) this.bedPrevPage.disabled = this.system.bedPage <= 0;
    if (this.bedNextPage) this.bedNextPage.disabled = this.system.bedPage >= total - 1;
  }

  _updateAlerts() {
    const list = this.alertsList;
    list.innerHTML = '';
    if (this.system.alerts.length === 0) {
      list.innerHTML = '<div class="empty-state alerts-empty">系统运行正常，暂无警报</div>';
      return;
    }
    const fmt = t => {
      const d = Math.floor(t / 86400);
      const h = Math.floor((t % 86400) / 3600);
      const m = Math.floor((t % 3600) / 60);
      return d > 0 ? `${d}天${h}:${String(m).padStart(2,'0')}` : `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
    };
    for (const alert of this.system.alerts.slice(0, 15)) {
      const div = document.createElement('div');
      div.className = `alert-item ${alert.level}`;
      div.innerHTML = `<div class="alert-header"><span class="alert-level">${alert.level === 'danger' ? '🔴 危险' : '🟡 警告'}</span><span class="alert-param">${alert.parameterLabel}: ${alert.valueDisplay}</span><span class="alert-time">${fmt(alert.time)}</span></div><div class="alert-message">${alert.message}</div><div class="alert-suggestion">💡 ${alert.suggestion}</div>`;
      list.appendChild(div);
    }
  }

  _updateChart() {
    this.chart.render(this.system.getChartHistory(), {
      ammonia: this.system.ammonia,
      nitrite: this.system.nitrite,
      nitrate: this.system.nitrate
    });
  }

  updateReport() {
    const s = this.system;
    const fmtTime = t => {
      const d = Math.floor(t / 86400);
      const h = Math.floor((t % 86400) / 3600);
      const m = Math.floor((t % 3600) / 60);
      if (d > 0) return `${d}天${h}小时${m}分`;
      if (h > 0) return `${h}小时${m}分`;
      return `${m}分钟`;
    };

    this.fishCount.textContent = s.fishes.length;
    this.fishAvgHealth.textContent = s.getAverageFishHealth().toFixed(1) + '%';
    this.fishAvgActivity.textContent = (s.getAverageActivity() * 100).toFixed(0) + '%';
    this.fishAmmoniaRate.textContent = (s.getTotalAmmoniaProduction() * 3600).toFixed(2);

    this.plantCount.textContent = s.plants.length;
    this.plantAvgHealth.textContent = s.getAveragePlantHealth().toFixed(1) + '%';
    this.plantHarvestable.textContent = s.getHarvestableCount();
    this.plantNitrateRate.textContent = (s.getTotalNitrateUptake() * 3600).toFixed(2);
    if (this.totalHarvests) this.totalHarvests.textContent = s.harvestStats.totalHarvests;
    if (this.totalYield) this.totalYield.textContent = s.harvestStats.totalYieldKg.toFixed(2);

    if (this.harvestLog) {
      this.harvestLog.innerHTML = '';
      if (s.harvestLog.length === 0) {
        this.harvestLog.innerHTML = '<div style="font-size:10px;color:#64748b;padding:4px 0">暂无采收记录</div>';
      } else {
        for (const h of s.harvestLog.slice(0, 5)) {
          const div = document.createElement('div');
          div.className = 'harvest-log-item';
          div.textContent = `${fmtTime(h.time)} - ${h.speciesName} ${h.yieldKg}kg (健康${h.health.toFixed(0)}%)`;
          this.harvestLog.appendChild(div);
        }
      }
    }

    if (this.autoWaterCount) this.autoWaterCount.textContent = s.autoCareStats.waterChangeCount;
    if (this.autoAerationCount) this.autoAerationCount.textContent = s.autoCareStats.aerationCount;
    if (this.pauseFeedCount) this.pauseFeedCount.textContent = s.autoCareStats.pauseFeedCount;
    if (this.autoReplantCount) this.autoReplantCount.textContent = s.autoCareStats.replantCount;

    this.plantProgressList.innerHTML = '';
    if (s.plants.length === 0) {
      this.plantProgressList.innerHTML = '<div style="color:#64748b;font-size:11px;padding:8px 0">暂无植物</div>';
    } else {
      for (const plant of s.plants.slice(0, 8)) {
        const cfg = CONFIG.PLANT_SPECIES[plant.species];
        const div = document.createElement('div');
        div.className = 'plant-progress-item';
        div.innerHTML = `<span class="plant-progress-name">${cfg.emoji} ${cfg.name}${plant.isMature ? ' <span class="harvest-icon">🌟</span>' : ''}</span><div class="plant-progress-bar"><div class="plant-progress-fill${plant.isMature ? ' harvestable' : ''}" style="width:${plant.growth}%"></div></div><span class="plant-progress-val">${plant.growth.toFixed(0)}%</span>`;
        this.plantProgressList.appendChild(div);
      }
      if (s.plants.length > 8) {
        const m = document.createElement('div');
        m.style.cssText = 'font-size:10px;color:#64748b;text-align:center;padding:4px';
        m.textContent = `还有 ${s.plants.length - 8} 株...`;
        this.plantProgressList.appendChild(m);
      }
    }

    this.warningCount.textContent = s.totalWarnings;
    this.dangerCount.textContent = s.totalDangers;
    const avgHS = s.getAverageHealthScore();
    this.avgHealthScore.textContent = avgHS.toFixed(1);
    this.runDuration.textContent = fmtTime(s.simulationTime);
    if (avgHS < 50) this.avgHealthScore.className = 'stat-value stat-danger';
    else if (avgHS < 75) this.avgHealthScore.className = 'stat-value stat-warning';
    else this.avgHealthScore.className = 'stat-value';

    const alertLabels = { ammonia: '氨氮', nitrite: '亚硝酸盐', nitrate: '硝酸盐', ph: 'pH', temperature: '温度', dissolvedOxygen: '溶解氧' };
    this.alertBreakdown.innerHTML = '';
    let hasBreakdown = false;
    for (const k of Object.keys(alertLabels)) {
      const c = (s.alertStats.warning[k] || 0) + (s.alertStats.danger[k] || 0);
      if (c > 0) {
        hasBreakdown = true;
        const d = document.createElement('div');
        d.className = `alert-breakdown-item ${k}`;
        d.innerHTML = `<span>${alertLabels[k]}</span><span class="alert-breakdown-count">${c}</span>`;
        this.alertBreakdown.appendChild(d);
      }
    }
    if (!hasBreakdown) {
      this.alertBreakdown.innerHTML = '<div style="font-size:10px;color:#64748b;padding:4px 0">暂无水质异常记录</div>';
    }

    const suggestions = s.generateSuggestions();
    this.suggestionList.innerHTML = '';
    for (const sug of suggestions) {
      const div = document.createElement('div');
      div.className = `suggestion-item suggestion-${sug.type}`;
      const icon = sug.type === 'good' ? '✅' : sug.type === 'warn' ? '⚠️' : '🚨';
      div.textContent = `${icon} ${sug.text}`;
      this.suggestionList.appendChild(div);
    }

    if (this.schemeMetrics) {
      const m = s.getSchemeMetrics();
      this.schemeMetrics.innerHTML = `
        <div class="scheme-metric"><span class="scheme-metric-label">当前健康分</span><span class="scheme-metric-value">${m.currentHealthScore.toFixed(1)}</span></div>
        <div class="scheme-metric"><span class="scheme-metric-label">平均健康分</span><span class="scheme-metric-value">${m.avgHealthScore.toFixed(1)}</span></div>
        <div class="scheme-metric"><span class="scheme-metric-label">系统稳定性</span><span class="scheme-metric-value">${m.stability.toFixed(0)}%</span></div>
        <div class="scheme-metric"><span class="scheme-metric-label">累计产量</span><span class="scheme-metric-value">${m.totalYieldKg.toFixed(2)}kg</span></div>
      `;
    }

    this._updateExperiments();
  }

  _updateExperiments() {
    if (!this.experimentList) return;
    this.experimentList.innerHTML = '';
    if (this.system.experiments.length === 0) {
      this.experimentList.innerHTML = '<div style="font-size:10px;color:#64748b;padding:8px 0;text-align:center;">暂无保存方案，点击"保存方案"按钮</div>';
      return;
    }
    for (const exp of this.system.experiments) {
      const card = document.createElement('div');
      card.className = 'experiment-card';
      const cfg = exp.config;
      const fishNames = cfg.fishes.map(f => CONFIG.FISH_SPECIES[f.species].emoji + CONFIG.FISH_SPECIES[f.species].name).join('、') || '无';
      const plantNames = cfg.plants.map(p => CONFIG.PLANT_SPECIES[p.species].emoji + CONFIG.PLANT_SPECIES[p.species].name).filter((v, i, a) => a.indexOf(v) === i).join('、') || '无';
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:6px;">
          <div class="experiment-name">📋 ${exp.name}</div>
          <div style="display:flex;gap:4px;">
            <button class="mini-btn" data-load="${exp.id}" title="加载">📥</button>
            <button class="mini-btn" data-dup="${exp.id}" title="复制">📋</button>
            <button class="mini-btn" data-del="${exp.id}" title="删除">🗑️</button>
          </div>
        </div>
        <div style="font-size:10px;color:#94a3b8;line-height:1.6;">
          <div>🐟 ${fishNames} (${cfg.fishes.length}条)</div>
          <div>🌿 ${plantNames} (${cfg.plants.length}株)</div>
          <div>🌡️ ${cfg.temperature.toFixed(1)}°C | pH ${cfg.ph.toFixed(2)} | 自动养护: ${Object.entries(cfg.autoCare).filter(([k,v]) => v).map(([k]) => {
            const map = { waterChange: '换水', aeration: '增氧', pauseFeed: '停喂', replant: '补种' };
            return map[k] || k;
          }).join('、') || '无'}</div>
          <div style="color:#0ea5e9;margin-top:4px;">稳定性: ${exp.metrics.stability.toFixed(0)}% | 产量: ${exp.metrics.totalYieldKg.toFixed(2)}kg | 健康分: ${exp.metrics.avgHealthScore.toFixed(1)}</div>
        </div>
      `;
      this.experimentList.appendChild(card);
    }
    this.experimentList.querySelectorAll('[data-load]').forEach(b => {
      b.addEventListener('click', () => {
        let ok = true;
        try { ok = confirm('加载此方案将重置当前模拟，是否继续？'); } catch (e) { ok = true; }
        if (ok) {
          this.system.loadExperiment(parseFloat(b.dataset.load));
          this.system.bedPage = 0;
          this._flash('方案已加载');
        }
      });
    });
    this.experimentList.querySelectorAll('[data-dup]').forEach(b => {
      b.addEventListener('click', () => {
        this.system.duplicateExperiment(parseFloat(b.dataset.dup));
        this._updateExperiments();
        this._flash('方案已复制');
      });
    });
    this.experimentList.querySelectorAll('[data-del]').forEach(b => {
      b.addEventListener('click', () => {
        let ok = true;
        try { ok = confirm('确定要删除此方案吗？'); } catch (e) { ok = true; }
        if (ok) {
          this.system.deleteExperiment(parseFloat(b.dataset.del));
          this._updateExperiments();
        }
      });
    });
  }

  _renderCompare() {
    if (!this.experimentCompare || !this.compareTable) return;
    const exps = this.system.experiments;
    if (exps.length < 2) {
      this.compareTable.innerHTML = `<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">至少需要 2 个方案才能对比，当前有 ${exps.length} 个</div>`;
      this.experimentCompare.style.display = 'block';
      return;
    }
    const metrics = [
      { key: 'stability', label: '系统稳定性', unit: '%' },
      { key: 'avgHealthScore', label: '平均健康分', unit: '' },
      { key: 'currentHealthScore', label: '当前健康分', unit: '' },
      { key: 'totalYieldKg', label: '累计产量', unit: 'kg' },
      { key: 'totalHarvests', label: '收获次数', unit: '次' },
      { key: 'totalWarnings', label: '预警次数', unit: '次', lower: true },
      { key: 'totalDangers', label: '危险次数', unit: '次', lower: true },
    ];
    let html = '<div class="compare-row compare-header"><div class="compare-cell">指标</div>';
    for (const e of exps) html += `<div class="compare-cell">${e.name}</div>`;
    html += '</div>';
    for (const m of metrics) {
      html += `<div class="compare-row"><div class="compare-cell compare-label">${m.label}</div>`;
      const values = exps.map(e => e.metrics[m.key]);
      const best = m.lower ? Math.min(...values) : Math.max(...values);
      for (let i = 0; i < exps.length; i++) {
        const isBest = values[i] === best;
        html += `<div class="compare-cell${isBest ? ' best' : ''}">${values[i].toFixed(1)}${m.unit}</div>`;
      }
      html += '</div>';
    }
    this.compareTable.innerHTML = html;
    this.experimentCompare.style.display = 'block';
  }
}

const system = new AquaponicsSystem();
const ui = new UIManager(system);

let lastFrame = performance.now();
let frameCount = 0;

function gameLoop() {
  const now = performance.now();
  const dtReal = (now - lastFrame) / 1000;
  lastFrame = now;

  const speedSlider = document.getElementById('speedSlider');
  const isPaused = speedSlider.dataset.paused === '1';
  const speed = parseInt(speedSlider.dataset.speed || '1');

  if (!isPaused) {
    const simDt = Math.min(dtReal * speed, 100) * 1;
    system.tick(simDt);
  }

  ui.updateDashboard();

  frameCount++;
  if (frameCount % 20 === 0) {
    ui.updateReport();
  }

  requestAnimationFrame(gameLoop);
}

system.addFish('tilapia');
system.addFish('koi');
system.addPlant('lettuce');
system.addPlant('mint');
system.addPlant('tomato');

gameLoop();
