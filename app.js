'use strict';

const CONFIG = {
  FISH_SPECIES: {
    tilapia: {
      name: '罗非鱼',
      emoji: '🐟',
      ammoniaProduction: 0.008,
      growthRate: 0.05,
      tempMin: 24, tempMax: 30,
      phMin: 6.5, phMax: 8.5,
      baseSize: 5
    },
    koi: {
      name: '锦鲤',
      emoji: '🐠',
      ammoniaProduction: 0.005,
      growthRate: 0.03,
      tempMin: 18, tempMax: 26,
      phMin: 7.0, phMax: 8.5,
      baseSize: 8
    },
    goldfish: {
      name: '金鱼',
      emoji: '🐡',
      ammoniaProduction: 0.003,
      growthRate: 0.02,
      tempMin: 16, tempMax: 24,
      phMin: 6.5, phMax: 8.0,
      baseSize: 3
    }
  },
  PLANT_SPECIES: {
    lettuce: {
      name: '生菜',
      emoji: '🥬',
      nitrateUptake: 0.015,
      growthRate: 0.08,
      tempMin: 18, tempMax: 26,
      phMin: 6.0, phMax: 7.0,
      daysToMature: 30
    },
    mint: {
      name: '薄荷',
      emoji: '🌿',
      nitrateUptake: 0.008,
      growthRate: 0.05,
      tempMin: 20, tempMax: 28,
      phMin: 6.5, phMax: 7.5,
      daysToMature: 45
    },
    tomato: {
      name: '番茄',
      emoji: '🍅',
      nitrateUptake: 0.025,
      growthRate: 0.03,
      tempMin: 22, tempMax: 28,
      phMin: 6.0, phMax: 6.8,
      daysToMature: 80
    }
  },
  ALERT_THRESHOLDS: {
    ammonia: { warn: 0.5, danger: 2.0, suggestion: '换水30%、减少喂食量、确保硝化系统正常运作' },
    nitrite: { warn: 0.1, danger: 0.5, suggestion: '换水20%、检查过滤系统、增加曝气' },
    nitrate: { warn: 100, danger: 150, suggestion: '增加更多植物、部分换水、减少鱼只密度' },
    ph: { warnLow: 6.5, warnHigh: 7.8, dangerLow: 6.0, dangerHigh: 8.5, suggestion: '使用pH调节剂调整至6.8-7.2范围' },
    temperature: { warnLow: 18, warnHigh: 30, dangerLow: 15, dangerHigh: 35, suggestion: '调节温控设备至22-28°C理想范围' },
    dissolvedOxygen: { warn: 6.0, danger: 4.0, suggestion: '开启增氧泵、减少鱼只密度、降低水温' }
  },
  MAX_HISTORY_POINTS: 600,
  TICK_INTERVAL_MS: 100
};

class AquaponicsSystem {
  constructor() {
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this.water = {
      volume: 500,
      ammonia: 0.1,
      nitrite: 0.02,
      nitrate: 15,
      ph: 7.0,
      temperature: 25,
      dissolvedOxygen: 7.5
    };
    this.fishes = [];
    this.plants = [];
    this.alerts = [];
    this.history = [];
    this.healthScore = 100;
    this._lastAlertCheck = {};
    this._feedingCooldown = 0;
  }

  tick(deltaSeconds) {
    if (this.paused) return;
    const dt = deltaSeconds * this.speed;
    this.time += dt;

    this._updateWaterChemistry(dt);
    this._updateFishes(dt);
    this._updatePlants(dt);
    this._updateHealthScore();
    this._checkAlerts();
    this._recordHistory();

    if (this._feedingCooldown > 0) {
      this._feedingCooldown = Math.max(0, this._feedingCooldown - dt);
    }
  }

  _updateWaterChemistry(dt) {
    const daysFactor = dt / 86400;
    const hoursFactor = dt / 3600;

    let ammoniaProduction = 0;
    for (const fish of this.fishes) {
      const species = CONFIG.FISH_SPECIES[fish.species];
      ammoniaProduction += species.ammoniaProduction * (fish.activity / 100) * (fish.size / 10);
    }
    this.water.ammonia += ammoniaProduction * hoursFactor;

    const tempFactor = Math.max(0.3, Math.min(1.5, (this.water.temperature - 15) / 15));
    const phFactor = Math.max(0.3, Math.min(1.3, 1 - Math.abs(this.water.ph - 7.2) * 0.3));

    const nitrosomonasRate = 0.05 * tempFactor * phFactor;
    const ammoniaToNitrite = Math.min(this.water.ammonia, this.water.ammonia * nitrosomonasRate * hoursFactor);
    this.water.ammonia -= ammoniaToNitrite;
    this.water.nitrite += ammoniaToNitrite * 0.8;

    const nitrobacterRate = 0.08 * tempFactor * phFactor;
    const nitriteToNitrate = Math.min(this.water.nitrite, this.water.nitrite * nitrobacterRate * hoursFactor);
    this.water.nitrite -= nitriteToNitrate;
    this.water.nitrate += nitriteToNitrate * 0.9;

    let nitrateUptake = 0;
    for (const plant of this.plants) {
      const species = CONFIG.PLANT_SPECIES[plant.species];
      const healthFactor = plant.health / 100;
      const growthFactor = plant.growth < 100 ? 1 : 0.3;
      nitrateUptake += species.nitrateUptake * healthFactor * growthFactor;
    }
    this.water.nitrate = Math.max(0, this.water.nitrate - nitrateUptake * hoursFactor);

    this.water.nitrate = Math.max(0, this.water.nitrate - this.water.nitrate * 0.001 * hoursFactor);

    const targetTemp = this._targetTemperature !== undefined ? this._targetTemperature : 25;
    this.water.temperature += (targetTemp - this.water.temperature) * Math.min(1, hoursFactor * 0.5);

    const targetPh = this._targetPh !== undefined ? this._targetPh : 7.0;
    this.water.ph += (targetPh - this.water.ph) * Math.min(1, hoursFactor * 0.3);

    this.water.dissolvedOxygen += (8.5 - this.water.dissolvedOxygen) * 0.005 * hoursFactor;
    this.water.dissolvedOxygen -= this.fishes.length * 0.002 * hoursFactor;
    const tempDoEffect = (this.water.temperature - 25) * 0.05;
    this.water.dissolvedOxygen -= tempDoEffect * hoursFactor;
    this.water.dissolvedOxygen = Math.max(0, Math.min(12, this.water.dissolvedOxygen));

    if (this._oxygenBoost > 0) {
      this.water.dissolvedOxygen = Math.min(12, this.water.dissolvedOxygen + this._oxygenBoost * hoursFactor);
      this._oxygenBoost = Math.max(0, this._oxygenBoost - hoursFactor);
    }

    this.water.ammonia = Math.max(0, this.water.ammonia);
    this.water.nitrite = Math.max(0, this.water.nitrite);
    this.water.nitrate = Math.max(0, this.water.nitrate);
    this.water.ph = Math.max(5, Math.min(9, this.water.ph));
  }

  _updateFishes(dt) {
    const daysFactor = dt / 86400;
    for (const fish of this.fishes) {
      const species = CONFIG.FISH_SPECIES[fish.species];
      fish.age += daysFactor;

      const tempOk = this.water.temperature >= species.tempMin && this.water.temperature <= species.tempMax;
      const phOk = this.water.ph >= species.phMin && this.water.ph <= species.phMax;
      const ammoniaOk = this.water.ammonia < 0.5;
      const nitriteOk = this.water.nitrite < 0.1;
      const doOk = this.water.dissolvedOxygen > 5;

      let healthDelta = 0;
      if (tempOk) healthDelta += 0.5; else healthDelta -= 2;
      if (phOk) healthDelta += 0.5; else healthDelta -= 1;
      if (ammoniaOk) healthDelta += 1; else healthDelta -= 3;
      if (nitriteOk) healthDelta += 1; else healthDelta -= 2;
      if (doOk) healthDelta += 1; else healthDelta -= 2;

      if (this._feedingCooldown > 86000) healthDelta += 2;

      fish.health = Math.max(0, Math.min(100, fish.health + healthDelta * daysFactor));

      fish.activity = Math.max(20, Math.min(100,
        fish.health * 0.5 +
        (tempOk ? 25 : 5) +
        (doOk ? 25 : 0) +
        (this._feedingCooldown > 86000 ? 10 : 0)
      ));

      if (fish.growth < 100 && fish.health > 50) {
        fish.growth = Math.min(100, fish.growth + species.growthRate * daysFactor * (fish.health / 100));
        fish.size = species.baseSize + (fish.growth / 100) * species.baseSize * 1.5;
      }
    }
  }

  _updatePlants(dt) {
    const daysFactor = dt / 86400;
    for (const plant of this.plants) {
      const species = CONFIG.PLANT_SPECIES[plant.species];
      plant.age += daysFactor;

      const tempOk = this.water.temperature >= species.tempMin && this.water.temperature <= species.tempMax;
      const phOk = this.water.ph >= species.phMin && this.water.ph <= species.phMax;
      const nitrateOk = this.water.nitrate > 10;

      let healthDelta = 0;
      if (tempOk) healthDelta += 1; else healthDelta -= 1.5;
      if (phOk) healthDelta += 1; else healthDelta -= 1;
      if (nitrateOk) healthDelta += 2; else healthDelta -= 1;

      plant.health = Math.max(0, Math.min(100, plant.health + healthDelta * daysFactor));

      if (plant.health > 40 && nitrateOk && tempOk) {
        plant.growth = Math.min(100, plant.growth + species.growthRate * daysFactor * (plant.health / 100));
      }

      if (plant.growth < 20) plant.stage = 'seedling';
      else if (plant.growth < 60) plant.stage = 'growing';
      else if (plant.growth < 95) plant.stage = 'mature';
      else plant.stage = 'harvestable';
    }
  }

  _updateHealthScore() {
    const thresh = CONFIG.ALERT_THRESHOLDS;
    const scoreParam = (value, warnMin, warnMax, idealMin, idealMax) => {
      if (value >= idealMin && value <= idealMax) return 100;
      if (value >= warnMin && value <= warnMax) return 70;
      if (value < warnMin) return Math.max(0, 100 - Math.abs(value - warnMin) * 15);
      return Math.max(0, 100 - Math.abs(value - warnMax) * 15);
    };

    const ammoniaScore = this.water.ammonia < thresh.ammonia.warn ? 100 :
      this.water.ammonia < thresh.ammonia.danger ? 60 : Math.max(0, 100 - (this.water.ammonia - thresh.ammonia.warn) * 30);
    const nitriteScore = this.water.nitrite < thresh.nitrite.warn ? 100 :
      this.water.nitrite < thresh.nitrite.danger ? 60 : Math.max(0, 100 - (this.water.nitrite - thresh.nitrite.warn) * 100);
    const nitrateScore = this.water.nitrate < thresh.nitrate.warn ? 100 :
      this.water.nitrate < thresh.nitrate.danger ? 70 : Math.max(0, 100 - (this.water.nitrate - thresh.nitrate.warn) * 0.5);
    const phScore = scoreParam(this.water.ph, thresh.ph.warnLow, thresh.ph.warnHigh, 6.8, 7.2);
    const tempScore = scoreParam(this.water.temperature, thresh.temperature.warnLow, thresh.temperature.warnHigh, 22, 28);
    const doScore = this.water.dissolvedOxygen > thresh.dissolvedOxygen.warn ? 100 :
      this.water.dissolvedOxygen > thresh.dissolvedOxygen.danger ? 60 : Math.max(0, 100 - (thresh.dissolvedOxygen.warn - this.water.dissolvedOxygen) * 20);

    this.healthScore = Math.round(
      0.30 * ammoniaScore +
      0.20 * nitriteScore +
      0.20 * nitrateScore +
      0.10 * phScore +
      0.10 * tempScore +
      0.10 * doScore
    );
  }

  _checkAlerts() {
    const now = Math.floor(this.time);
    const thresh = CONFIG.ALERT_THRESHOLDS;

    const checks = [
      {
        key: 'ammonia',
        level: this.water.ammonia > thresh.ammonia.danger ? 'danger' :
               this.water.ammonia > thresh.ammonia.warn ? 'warning' : null,
        message: `氨氮浓度过高: ${this.water.ammonia.toFixed(2)} mg/L`,
        suggestion: thresh.ammonia.suggestion,
        paramName: '氨氮'
      },
      {
        key: 'nitrite',
        level: this.water.nitrite > thresh.nitrite.danger ? 'danger' :
               this.water.nitrite > thresh.nitrite.warn ? 'warning' : null,
        message: `亚硝酸盐浓度过高: ${this.water.nitrite.toFixed(3)} mg/L`,
        suggestion: thresh.nitrite.suggestion,
        paramName: '亚硝酸盐'
      },
      {
        key: 'nitrate',
        level: this.water.nitrate > thresh.nitrate.danger ? 'danger' :
               this.water.nitrate > thresh.nitrate.warn ? 'warning' : null,
        message: `硝酸盐浓度过高: ${this.water.nitrate.toFixed(1)} mg/L`,
        suggestion: thresh.nitrate.suggestion,
        paramName: '硝酸盐'
      },
      {
        key: 'ph',
        level: (this.water.ph < thresh.ph.dangerLow || this.water.ph > thresh.ph.dangerHigh) ? 'danger' :
               (this.water.ph < thresh.ph.warnLow || this.water.ph > thresh.ph.warnHigh) ? 'warning' : null,
        message: `pH值异常: ${this.water.ph.toFixed(2)}`,
        suggestion: thresh.ph.suggestion,
        paramName: 'pH值'
      },
      {
        key: 'temperature',
        level: (this.water.temperature < thresh.temperature.dangerLow || this.water.temperature > thresh.temperature.dangerHigh) ? 'danger' :
               (this.water.temperature < thresh.temperature.warnLow || this.water.temperature > thresh.temperature.warnHigh) ? 'warning' : null,
        message: `温度异常: ${this.water.temperature.toFixed(1)}°C`,
        suggestion: thresh.temperature.suggestion,
        paramName: '温度'
      },
      {
        key: 'dissolvedOxygen',
        level: this.water.dissolvedOxygen < thresh.dissolvedOxygen.danger ? 'danger' :
               this.water.dissolvedOxygen < thresh.dissolvedOxygen.warn ? 'warning' : null,
        message: `溶解氧不足: ${this.water.dissolvedOxygen.toFixed(2)} mg/L`,
        suggestion: thresh.dissolvedOxygen.suggestion,
        paramName: '溶解氧'
      }
    ];

    for (const check of checks) {
      if (check.level && now - (this._lastAlertCheck[check.key] || -1000) >= 60) {
        this.addAlert(check.level, check.message, check.suggestion);
        this._lastAlertCheck[check.key] = now;
      } else if (!check.level) {
        this._lastAlertCheck[check.key] = null;
      }
    }
  }

  _recordHistory() {
    const recordInterval = 1;
    const lastRecord = this.history.length > 0 ? this.history[this.history.length - 1].time : -Infinity;
    if (this.time - lastRecord >= recordInterval) {
      this.history.push({
        time: this.time,
        ammonia: this.water.ammonia,
        nitrite: this.water.nitrite,
        nitrate: this.water.nitrate,
        ph: this.water.ph,
        temperature: this.water.temperature,
        dissolvedOxygen: this.water.dissolvedOxygen
      });
      if (this.history.length > CONFIG.MAX_HISTORY_POINTS) {
        this.history.shift();
      }
    }
  }

  addFish(speciesId) {
    const species = CONFIG.FISH_SPECIES[speciesId];
    if (!species) return null;
    const fish = {
      id: 'fish_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      species: speciesId,
      name: species.name + ' #' + (this.fishes.length + 1),
      age: 0,
      health: 85,
      activity: 80,
      growth: 0,
      size: species.baseSize
    };
    this.fishes.push(fish);
    return fish;
  }

  removeFish(id) {
    this.fishes = this.fishes.filter(f => f.id !== id);
  }

  addPlant(speciesId) {
    const species = CONFIG.PLANT_SPECIES[speciesId];
    if (!species) return null;
    const plant = {
      id: 'plant_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      species: speciesId,
      name: species.name + ' #' + (this.plants.length + 1),
      age: 0,
      health: 90,
      growth: 5,
      stage: 'seedling'
    };
    this.plants.push(plant);
    return plant;
  }

  removePlant(id) {
    this.plants = this.plants.filter(p => p.id !== id);
  }

  feed() {
    if (this._feedingCooldown > 0) return false;
    this._feedingCooldown = 86400;
    for (const fish of this.fishes) {
      fish.activity = Math.min(100, fish.activity + 15);
    }
    this.water.ammonia += 0.05 * this.fishes.length;
    return true;
  }

  changeWater(percent = 0.3) {
    const freshWater = {
      ammonia: 0.01,
      nitrite: 0.005,
      nitrate: 5,
      ph: 7.2,
      temperature: 24,
      dissolvedOxygen: 8.5
    };
    this.water.ammonia = this.water.ammonia * (1 - percent) + freshWater.ammonia * percent;
    this.water.nitrite = this.water.nitrite * (1 - percent) + freshWater.nitrite * percent;
    this.water.nitrate = this.water.nitrate * (1 - percent) + freshWater.nitrate * percent;
    this.water.ph = this.water.ph * (1 - percent) + freshWater.ph * percent;
    this.water.temperature = this.water.temperature * (1 - percent) + freshWater.temperature * percent;
    this.water.dissolvedOxygen = this.water.dissolvedOxygen * (1 - percent) + freshWater.dissolvedOxygen * percent;
  }

  setTargetPh(ph) {
    this._targetPh = Math.max(6, Math.min(8.5, ph));
  }

  setTargetTemperature(temp) {
    this._targetTemperature = Math.max(15, Math.min(35, temp));
  }

  boostOxygen() {
    this._oxygenBoost = 1.5;
  }

  addAlert(level, message, suggestion) {
    this.alerts.unshift({
      id: 'alert_' + Date.now(),
      time: this.time,
      level,
      message,
      suggestion
    });
    if (this.alerts.length > 50) {
      this.alerts.pop();
    }
  }

  clearAlerts() {
    this.alerts = [];
  }

  getSensorReading(type) {
    const noise = () => (Math.random() - 0.5) * 0.05;
    switch (type) {
      case 'ph': return +(this.water.ph + noise() * 0.4).toFixed(2);
      case 'temperature': return +(this.water.temperature + noise() * 1.0).toFixed(1);
      case 'dissolvedOxygen': return +(this.water.dissolvedOxygen + noise() * 0.5).toFixed(2);
      case 'volume': return this.water.volume;
      default: return 0;
    }
  }

  getParamStatus(param) {
    const thresh = CONFIG.ALERT_THRESHOLDS;
    switch (param) {
      case 'ph':
        if (this.water.ph < thresh.ph.dangerLow || this.water.ph > thresh.ph.dangerHigh) return 'danger';
        if (this.water.ph < thresh.ph.warnLow || this.water.ph > thresh.ph.warnHigh) return 'warning';
        return 'normal';
      case 'temperature':
        if (this.water.temperature < thresh.temperature.dangerLow || this.water.temperature > thresh.temperature.dangerHigh) return 'danger';
        if (this.water.temperature < thresh.temperature.warnLow || this.water.temperature > thresh.temperature.warnHigh) return 'warning';
        return 'normal';
      case 'dissolvedOxygen':
        if (this.water.dissolvedOxygen < thresh.dissolvedOxygen.danger) return 'danger';
        if (this.water.dissolvedOxygen < thresh.dissolvedOxygen.warn) return 'warning';
        return 'normal';
      default:
        return 'normal';
    }
  }

  exportCSV() {
    const headers = ['时间(秒)', '氨氮(mg/L)', '亚硝酸盐(mg/L)', '硝酸盐(mg/L)', 'pH', '温度(°C)', '溶解氧(mg/L)'];
    const rows = this.history.map(h => [
      h.time.toFixed(0),
      h.ammonia.toFixed(4),
      h.nitrite.toFixed(4),
      h.nitrate.toFixed(2),
      h.ph.toFixed(2),
      h.temperature.toFixed(2),
      h.dissolvedOxygen.toFixed(2)
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    return '\uFEFF' + csv;
  }

  reset() {
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this.water = {
      volume: 500,
      ammonia: 0.1,
      nitrite: 0.02,
      nitrate: 15,
      ph: 7.0,
      temperature: 25,
      dissolvedOxygen: 7.5
    };
    this.fishes = [];
    this.plants = [];
    this.alerts = [];
    this.history = [];
    this.healthScore = 100;
    this._targetPh = undefined;
    this._targetTemperature = undefined;
    this._oxygenBoost = 0;
    this._feedingCooldown = 0;
    this._lastAlertCheck = {};
  }
}

class UIManager {
  constructor(system) {
    this.system = system;
    this._initElements();
    this._initEventListeners();
  }

  _initElements() {
    this.els = {
      healthScore: document.getElementById('healthScore'),
      healthRing: document.getElementById('healthRing'),
      systemTime: document.getElementById('systemTime'),
      phValue: document.getElementById('phValue'),
      phStatus: document.getElementById('phStatus'),
      tempValue: document.getElementById('tempValue'),
      tempStatus: document.getElementById('tempStatus'),
      doValue: document.getElementById('doValue'),
      doStatus: document.getElementById('doStatus'),
      volumeValue: document.getElementById('volumeValue'),
      sensorPh: document.getElementById('sensorPh'),
      sensorTemp: document.getElementById('sensorTemp'),
      sensorDo: document.getElementById('sensorDo'),
      btnFeed: document.getElementById('btnFeed'),
      btnWaterChange: document.getElementById('btnWaterChange'),
      btnOxygen: document.getElementById('btnOxygen'),
      phSlider: document.getElementById('phSlider'),
      phSliderValue: document.getElementById('phSliderValue'),
      tempSlider: document.getElementById('tempSlider'),
      tempSliderValue: document.getElementById('tempSliderValue'),
      fishSelect: document.getElementById('fishSelect'),
      addFishBtn: document.getElementById('addFishBtn'),
      plantSelect: document.getElementById('plantSelect'),
      addPlantBtn: document.getElementById('addPlantBtn'),
      fishList: document.getElementById('fishList'),
      plantList: document.getElementById('plantList'),
      fishesContainer: document.getElementById('fishesContainer'),
      plantsContainer: document.getElementById('plantsContainer'),
      alertsList: document.getElementById('alertsList'),
      clearAlerts: document.getElementById('clearAlerts'),
      pauseBtn: document.getElementById('pauseBtn'),
      pauseIcon: document.getElementById('pauseIcon'),
      pauseText: document.getElementById('pauseText'),
      resetBtn: document.getElementById('resetBtn'),
      speedSlider: document.getElementById('speedSlider'),
      speedValue: document.getElementById('speedValue'),
      exportBtn: document.getElementById('exportBtn'),
      chart: document.getElementById('waterChart'),
      tabBtns: document.querySelectorAll('.tab-btn'),
      tabContents: document.querySelectorAll('.tab-content')
    };
  }

  _initEventListeners() {
    this.els.btnFeed.addEventListener('click', () => {
      if (this.system.feed()) {
        this._flashButton(this.els.btnFeed);
      }
    });
    this.els.btnWaterChange.addEventListener('click', () => {
      this.system.changeWater(0.3);
      this._flashButton(this.els.btnWaterChange);
    });
    this.els.btnOxygen.addEventListener('click', () => {
      this.system.boostOxygen();
      this._flashButton(this.els.btnOxygen);
    });

    this.els.phSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.els.phSliderValue.textContent = val.toFixed(1);
      this.system.setTargetPh(val);
    });
    this.els.tempSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.els.tempSliderValue.textContent = val.toFixed(1);
      this.system.setTargetTemperature(val);
    });

    this.els.addFishBtn.addEventListener('click', () => {
      const val = this.els.fishSelect.value;
      if (val) {
        this.system.addFish(val);
        this.els.fishSelect.value = '';
        this.updateOrganisms();
      }
    });
    this.els.addPlantBtn.addEventListener('click', () => {
      const val = this.els.plantSelect.value;
      if (val) {
        this.system.addPlant(val);
        this.els.plantSelect.value = '';
        this.updateOrganisms();
      }
    });

    this.els.clearAlerts.addEventListener('click', () => {
      this.system.clearAlerts();
      this.updateAlerts();
    });

    this.els.pauseBtn.addEventListener('click', () => {
      this.system.paused = !this.system.paused;
      this.els.pauseIcon.textContent = this.system.paused ? '▶️' : '⏸️';
      this.els.pauseText.textContent = this.system.paused ? '继续' : '暂停';
    });

    this.els.resetBtn.addEventListener('click', () => {
      if (confirm('确定要重置整个系统吗？所有数据将被清除。')) {
        this.system.reset();
        this.els.phSlider.value = 7.0;
        this.els.phSliderValue.textContent = '7.0';
        this.els.tempSlider.value = 25;
        this.els.tempSliderValue.textContent = '25';
        this.els.speedSlider.value = 1;
        this.els.speedValue.textContent = '1x';
        this.els.pauseIcon.textContent = '⏸️';
        this.els.pauseText.textContent = '暂停';
        this.updateAll();
      }
    });

    this.els.speedSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value);
      this.system.speed = val;
      this.els.speedValue.textContent = val + 'x';
    });

    this.els.exportBtn.addEventListener('click', () => this._exportCSV());

    this.els.tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        this.els.tabBtns.forEach(b => b.classList.toggle('active', b === btn));
        document.getElementById('tabFish').classList.toggle('active', tab === 'fish');
        document.getElementById('tabPlant').classList.toggle('active', tab === 'plant');
      });
    });
  }

  _flashButton(btn) {
    btn.style.transform = 'scale(0.95)';
    setTimeout(() => btn.style.transform = '', 100);
  }

  _exportCSV() {
    const csv = this.system.exportCSV();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `aquaponics_data_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  formatTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  updateHealth() {
    this.els.healthScore.textContent = this.system.healthScore;
    const circumference = 2 * Math.PI * 50;
    const offset = circumference * (1 - this.system.healthScore / 100);
    this.els.healthRing.style.strokeDashoffset = offset;
    let color = '#27AE60';
    if (this.system.healthScore < 40) color = '#E74C3C';
    else if (this.system.healthScore < 70) color = '#E67E22';
    this.els.healthRing.style.stroke = color;
    this.els.healthRing.style.filter = `drop-shadow(0 0 6px ${color})`;
  }

  updateTime() {
    this.els.systemTime.textContent = '模拟时间: ' + this.formatTime(this.system.time);
  }

  updateSensors() {
    this.els.phValue.textContent = this.system.getSensorReading('ph');
    this.els.tempValue.textContent = this.system.getSensorReading('temperature');
    this.els.doValue.textContent = this.system.getSensorReading('dissolvedOxygen');
    this.els.volumeValue.textContent = this.system.getSensorReading('volume');

    this._setSensorStatus('ph', this.system.getParamStatus('ph'));
    this._setSensorStatus('temperature', this.system.getParamStatus('temperature'));
    this._setSensorStatus('dissolvedOxygen', this.system.getParamStatus('dissolvedOxygen'));
  }

  _setSensorStatus(sensor, status) {
    const card = sensor === 'ph' ? this.els.sensorPh :
                 sensor === 'temperature' ? this.els.sensorTemp : this.els.sensorDo;
    card.classList.remove('warning', 'danger');
    if (status === 'warning') card.classList.add('warning');
    if (status === 'danger') card.classList.add('danger');
  }

  updateOrganisms() {
    this._updateFishList();
    this._updatePlantList();
    this._updateVisualOrganisms();
  }

  _updateFishList() {
    if (this.system.fishes.length === 0) {
      this.els.fishList.innerHTML = '<div class="empty-state">暂无鱼类，点击上方添加</div>';
      return;
    }
    this.els.fishList.innerHTML = this.system.fishes.map(fish => {
      const species = CONFIG.FISH_SPECIES[fish.species];
      const healthClass = fish.health < 40 ? 'danger' : fish.health < 70 ? 'warning' : '';
      const activityClass = fish.activity < 40 ? 'danger' : fish.activity < 70 ? 'warning' : '';
      return `
        <div class="organism-item" data-id="${fish.id}">
          <div class="organism-avatar">${species.emoji}</div>
          <div class="organism-info">
            <div class="organism-name">${fish.name} <span style="color: var(--text-muted); font-size: 11px;">${fish.size.toFixed(1)}cm</span></div>
            <div class="organism-stats">
              <div class="stat-item">
                ❤️ 健康
                <div class="stat-bar"><div class="stat-bar-fill ${healthClass}" style="width: ${fish.health}%"></div></div>
                <span style="color: var(--text-muted)">${Math.round(fish.health)}%</span>
              </div>
              <div class="stat-item">
                ⚡ 活跃
                <div class="stat-bar"><div class="stat-bar-fill ${activityClass}" style="width: ${fish.activity}%"></div></div>
                <span style="color: var(--text-muted)">${Math.round(fish.activity)}%</span>
              </div>
            </div>
          </div>
          <button class="remove-btn" data-remove-fish="${fish.id}">×</button>
        </div>
      `;
    }).join('');
    this.els.fishList.querySelectorAll('[data-remove-fish]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.system.removeFish(e.currentTarget.dataset.removeFish);
        this.updateOrganisms();
      });
    });
  }

  _updatePlantList() {
    if (this.system.plants.length === 0) {
      this.els.plantList.innerHTML = '<div class="empty-state">暂无植物，点击上方添加</div>';
      return;
    }
    const stageNames = { seedling: '幼苗', growing: '生长中', mature: '成熟', harvestable: '可收获' };
    this.els.plantList.innerHTML = this.system.plants.map(plant => {
      const species = CONFIG.PLANT_SPECIES[plant.species];
      const healthClass = plant.health < 40 ? 'danger' : plant.health < 70 ? 'warning' : '';
      const growthClass = plant.growth < 40 ? '' : plant.growth < 80 ? 'warning' : '';
      return `
        <div class="organism-item" data-id="${plant.id}">
          <div class="organism-avatar">${species.emoji}</div>
          <div class="organism-info">
            <div class="organism-name">${plant.name} <span style="color: var(--text-muted); font-size: 11px;">${stageNames[plant.stage]}</span></div>
            <div class="organism-stats">
              <div class="stat-item">
                ❤️ 健康
                <div class="stat-bar"><div class="stat-bar-fill ${healthClass}" style="width: ${plant.health}%"></div></div>
                <span style="color: var(--text-muted)">${Math.round(plant.health)}%</span>
              </div>
              <div class="stat-item">
                🌱 生长
                <div class="stat-bar"><div class="stat-bar-fill ${growthClass}" style="width: ${plant.growth}%; background: var(--accent-green);"></div></div>
                <span style="color: var(--text-muted)">${Math.round(plant.growth)}%</span>
              </div>
            </div>
          </div>
          <button class="remove-btn" data-remove-plant="${plant.id}">×</button>
        </div>
      `;
    }).join('');
    this.els.plantList.querySelectorAll('[data-remove-plant]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.system.removePlant(e.currentTarget.dataset.removePlant);
        this.updateOrganisms();
      });
    });
  }

  _updateVisualOrganisms() {
    this.els.fishesContainer.innerHTML = this.system.fishes.map((fish, i) => {
      const species = CONFIG.FISH_SPECIES[fish.species];
      const top = 15 + (i % 4) * 20;
      const duration = 8 - (fish.activity / 100) * 4;
      const delay = (i * 1.3) % duration;
      return `<div class="fish-swim" style="top: ${top}%; animation-duration: ${duration}s; animation-delay: -${delay}s; font-size: ${18 + fish.size}px;">${species.emoji}</div>`;
    }).join('');

    this.els.plantsContainer.innerHTML = this.system.plants.map((plant, i) => {
      const species = CONFIG.PLANT_SPECIES[plant.species];
      const size = 16 + (plant.growth / 100) * 16;
      return `<span class="plant-icon" style="font-size: ${size}px; animation-delay: ${i * 0.3}s; opacity: ${0.4 + (plant.health / 100) * 0.6};">${species.emoji}</span>`;
    }).join('');
  }

  updateAlerts() {
    if (this.system.alerts.length === 0) {
      this.els.alertsList.innerHTML = '<div class="empty-state alerts-empty">系统运行正常，暂无警报</div>';
      return;
    }
    this.els.alertsList.innerHTML = this.system.alerts.slice(0, 20).map(alert => `
      <div class="alert-item ${alert.level}">
        <div class="alert-header">
          <span class="alert-type">${alert.level === 'danger' ? '🚨 危险' : '⚠️ 警告'}</span>
          <span class="alert-time">${this.formatTime(alert.time)}</span>
        </div>
        <div class="alert-message">${alert.message}</div>
        <div class="alert-suggestion">💡 ${alert.suggestion}</div>
      </div>
    `).join('');
  }

  updateAll() {
    this.updateHealth();
    this.updateTime();
    this.updateSensors();
    this.updateOrganisms();
    this.updateAlerts();
  }
}

class ChartRenderer {
  constructor(canvas, system) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.system = system;
    this._resize();
    window.addEventListener('resize', () => this._resize());
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this.width = rect.width;
    this.height = rect.height;
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const padding = { top: 15, right: 15, bottom: 25, left: 45 };
    const plotW = w - padding.left - padding.right;
    const plotH = h - padding.top - padding.bottom;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(90, 125, 153, 0.15)';
    ctx.lineWidth = 1;
    ctx.font = '10px "Space Mono", monospace';
    ctx.fillStyle = '#5A7D99';

    const yMax = 5;
    const ySteps = 5;
    for (let i = 0; i <= ySteps; i++) {
      const y = padding.top + plotH - (i / ySteps) * plotH;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(w - padding.right, y);
      ctx.stroke();
      const val = (i / ySteps) * yMax;
      ctx.textAlign = 'right';
      ctx.fillText(val.toFixed(1), padding.left - 6, y + 3);
    }

    if (this.system.history.length < 2) return;

    const data = this.system.history;
    const drawLine = (key, color, maxVal) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      data.forEach((p, i) => {
        const x = padding.left + (i / (data.length - 1)) * plotW;
        const val = Math.min(p[key], maxVal);
        const y = padding.top + plotH - (val / maxVal) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (data.length > 0) {
        const last = data[data.length - 1];
        const x = padding.left + plotW;
        const val = Math.min(last[key], maxVal);
        const y = padding.top + plotH - (val / maxVal) * plotH;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawLine('ammonia', '#E74C3C', 5);
    drawLine('nitrite', '#E67E22', 2);
    drawLine('nitrate', '#27AE60', 200);
  }
}

const system = new AquaponicsSystem();
const ui = new UIManager(system);
const chart = new ChartRenderer(document.getElementById('waterChart'), system);

system.addFish('tilapia');
system.addFish('tilapia');
system.addPlant('lettuce');
system.addPlant('lettuce');
system.addPlant('mint');

ui.updateAll();

let lastTime = performance.now();
let frameCount = 0;

function gameLoop(now) {
  const deltaMs = now - lastTime;
  lastTime = now;
  const deltaSec = deltaMs / 1000;

  system.tick(deltaSec);

  frameCount++;
  if (frameCount % 2 === 0) {
    ui.updateHealth();
    ui.updateTime();
    ui.updateSensors();
  }
  if (frameCount % 10 === 0) {
    ui.updateOrganisms();
    ui.updateAlerts();
  }

  chart.render();

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
