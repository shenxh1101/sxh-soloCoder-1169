## 1. 架构设计

纯前端单页应用，无需后端服务。所有模拟逻辑在浏览器端运行，使用原生HTML/CSS/JavaScript实现。

```mermaid
flowchart LR
    A["index.html 页面结构"] --> B["style.css 样式层"]
    A --> C["app.js 应用层"]
    C --> D["AquaponicsEngine 模拟引擎"]
    C --> E["UIManager 界面管理"]
    C --> F["ChartRenderer 图表渲染"]
    C --> G["DataExporter 数据导出"]
    D --> H["Fish 鱼类模型"]
    D --> I["Plant 植物模型"]
    D --> J["WaterChemistry 水质化学模型"]
    D --> K["Sensor 传感器模型"]
```

## 2. 技术描述

- **前端**：原生 HTML5 + CSS3 + JavaScript (ES2020)
- **图表绘制**：Canvas 2D API（无需第三方库）
- **数据存储**：内存存储 + Blob API导出CSV
- **动画**：requestAnimationFrame 实现流畅动画
- **无需构建工具**：直接在浏览器中运行

## 3. 目录结构

```
/
├── index.html          # 主页面
├── style.css           # 样式文件
└── app.js              # 应用逻辑
```

## 4. 核心数据模型

### 4.1 系统状态 (SystemState)
```typescript
interface SystemState {
  time: number;                  // 模拟时间（秒）
  speed: number;                 // 模拟速度倍率
  paused: boolean;               // 是否暂停
  water: {
    volume: number;              // 水量（升）
    ammonia: number;             // 氨氮 mg/L
    nitrite: number;             // 亚硝酸盐 mg/L
    nitrate: number;             // 硝酸盐 mg/L
    ph: number;                  // pH值
    temperature: number;         // 温度 °C
    dissolvedOxygen: number;     // 溶解氧 mg/L
  };
  fishes: Fish[];
  plants: Plant[];
  sensors: Sensor[];
  alerts: Alert[];
  history: HistoryPoint[];
  healthScore: number;           // 0-100 健康评分
}
```

### 4.2 鱼类 (Fish)
```typescript
interface Fish {
  id: string;
  species: 'tilapia' | 'koi' | 'goldfish';
  name: string;
  age: number;                   // 天数
  health: number;                // 0-100
  activity: number;              // 0-100 活跃度
  size: number;                  // cm
}
```

### 4.3 植物 (Plant)
```typescript
interface Plant {
  id: string;
  species: 'lettuce' | 'mint' | 'tomato';
  name: string;
  age: number;
  health: number;
  growth: number;                // 0-100 生长进度
  stage: 'seedling' | 'growing' | 'mature' | 'harvestable';
}
```

### 4.4 历史数据点 (HistoryPoint)
```typescript
interface HistoryPoint {
  time: number;
  ammonia: number;
  nitrite: number;
  nitrate: number;
  ph: number;
  temperature: number;
  dissolvedOxygen: number;
}
```

## 5. 核心算法

### 5.1 氮循环模拟
每帧(Δt)计算：
1. 鱼产生氨氮：`ammonia += Σ(fish.ammoniaProduction * fish.activity) * Δt`
2. 亚硝化作用（氨→亚硝酸盐）：受温度、pH影响，速率约 0.05/min
3. 硝化作用（亚硝酸盐→硝酸盐）：速率约 0.08/min
4. 植物吸收硝酸盐：`nitrate -= Σ(plant.nitrateUptake * plant.health) * Δt`
5. 反硝化作用（缓慢）：硝酸盐微量减少

### 5.2 健康评分算法
```
healthScore = 
  0.3 * ammoniaScore +      // 氨氮越低越好
  0.2 * nitriteScore +      // 亚硝酸盐越低越好
  0.2 * nitrateScore +      // 硝酸盐适中最好
  0.1 * phScore +           // pH接近7最好
  0.1 * temperatureScore +  // 温度在适宜范围
  0.1 * doScore             // 溶解氧越高越好
```

### 5.3 传感器数据
每个传感器读取真实值并添加随机噪声模拟真实传感器误差：
```
reading = trueValue + random(-0.05*range, +0.05*range)
```

## 6. 事件与警报阈值

| 参数 | 警告阈值 | 危险阈值 | 建议措施 |
|------|----------|----------|----------|
| 氨氮 | > 0.5 mg/L | > 2.0 mg/L | 换水、减少喂食、增加硝化细菌 |
| 亚硝酸盐 | > 0.1 mg/L | > 0.5 mg/L | 换水、检查过滤系统 |
| 硝酸盐 | > 100 mg/L | > 150 mg/L | 增加植物、部分换水 |
| pH | < 6.5 或 > 7.8 | < 6.0 或 > 8.5 | 添加pH调节剂 |
| 温度 | < 18°C 或 > 30°C | < 15°C 或 > 35°C | 调节温控设备 |
| 溶解氧 | < 6 mg/L | < 4 mg/L | 增氧、减少鱼只密度 |
