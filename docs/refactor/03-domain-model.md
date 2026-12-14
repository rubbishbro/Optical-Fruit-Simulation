# 03　领域模型与数据兼容

[范围](01-project-scope.md) · [架构](02-architecture.md) · [迁移与验收](04-migration-plan.md)

以下是目标语义和读写规则。P0 未改变任何已发布的 JSON 或 CSV 格式。新增名称均为建议。针对现有读写器，优先在边界做转换。

## 三种版本分别管理

| 文件范围 | 当前标记 | 边界 |
|---|---|---|
| C++ 场景及仿真输出 | schema_version 1 | 配置和 `simulation/cpp/manifest.json` 记录数值计算 |
| Run 目录 | schema_version 1 | 根 manifest、status、artifacts 和可选 request 记录一次任务，见 [Run 契约](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/docs/RUN_CONTRACT.md) |
| 实验数据表 | schema_version 2 | `source_type=experimental`，独立的样本、测量和通道校验 |
| 工作流及阶段文件 | schema_version 3 | 实验定义、参数、选择结果、预测和回放信息 |

不能仅凭版本数字识别文件。内层 C++ 的 synthetic 或 shape_model 描述仿真输入，外层 Run 的 synthetic_physics 描述生成途径。保留两者原值。实验数据的 experimental 也不能直接作为 Run v1 来源枚举写入。

## 物理模型

| 对象 | 最小信息 | 约束 |
|---|---|---|
| Geometry | 球体层界面或网格表面、中心、区域拓扑 | 同一场景只有一种实际输运几何。网格的包围半径只作尺度参考 |
| Region / Material | 稳定区域编号、名称、波长及光学参数 | 每个波长覆盖全部区域。按编号关联统计，保存区域名称映射 |
| Source / Detector | 位置、方向、几何、接收范围和采样方式 | 长度 mm、波长 nm、角度输入 deg，方向归一化。NA 与半角互斥 |
| Scene | 几何、材料表、外部介质、源和探测器 | 场景参数与线程数、文件名、窗口状态分离 |
| Execution / Scoring | 实际后端、种子、每波长光子数、批次、终止策略、计分选项 | 缺省与显式 0 分开表达，执行前验证最终组合 |
| Photon / Segment | 光子编号、波长、位置、方向、权重、区域、事件、段端点 | 跨界面保留剩余光学厚度。段计分在区域切换前归入原区域 |
| Tallies / Result | 原始累加量、计数、直方图、归一化指标 | 每个波长独立归一化，保存失败计数和统计定义，不能重复扣除探测权重 |

吸收和散射系数单位均为 mm⁻¹。输入 μs′ 时使用 μs = μs′ / (1 − g)，转换只在边界执行一次。物理坐标采用右手系、+Y 向上、毫米。Unity 只应用一次 manifest 的 world_to_unity 变换。

**深度需要注明算法。** 球体取线段上距球心最近点，由半径减去该距离。网格当前按局部径向表面估算，每段分 8 个区间，包含端点共 9 次采样。即便两列都使用 mm，也应分别记录算法与采样精度。

## 数据对象与通道

一条光谱至少有样本标识、测量标识、波长轴、数值、物理量、单位和来源。批量矩阵限制为同一通道与同一波长网格。矩阵形状为样本测量数 × 波长数，标签与分组沿行对齐。

| 来源与字段 | 建议内部通道 | 解释与限制 |
|---|---|---|
| C++ summary.csv 的 reflectance | total_reflectance | 总反射率 R，独立于探测器视场 |
| C++ instrument.csv 或物理 Run 的 detected_reflectance | detector_reflectance | 当前数值等于 detection_efficiency，受仪器几何与接收角影响 |
| instrument.csv 的 detected_weight | detected_weight | 已接收权重之和，随发射数变化，不作为归一化反射率 |
| 数学 Run 的 reflectance | synthetic_reflectance | 生成器代理光谱，始终保留 synthetic_math |
| 实验 v2 的 reflectance、transmittance | measured_reflectance、measured_transmittance | 按通道和测量条件解释，比例范围 0 至 1 |
| 实验 v2 的 mu_a_mm_inv、mu_s_prime_mm_inv | absorption、reduced_scattering | 光学系数，保持 mm⁻¹ 和组织信息 |

### 物理 Run 的首个读取用例

基线诊断使用 `sphere_ring_detector.json`，每波长 128 个光子。下列为期望的内存表示，字段名称尚未写入 v1 文件。

```text
source_type       synthetic_physics
sample_id         PHYS-physical
quantity          detector_reflectance
wavelengths_nm    [500, 600, 700, 800, 900, 1000]
X.shape           (1, 6)
target_status     not_available
y                 None
```

读取顺序如下。

1. 判断文件类型与来源，校验 Run 的标识、状态、登记文件和哈希。目录完整性与可训练性分别报告。
2. 解析请求通道。没有指定时，只有唯一明确的默认通道才自动选择。不得用“读不到反射率就拿另一列”来处理不同物理量。
3. 按样本、测量、组织、通道和波长的有效组合检查唯一性。单测量 v1 文件允许缺少 measurement_id。重复键报错，禁止覆盖前一行。
4. 按样本表顺序对齐行，按数值波长升序排列列。缺失通道、非有限值、波长网格不一致时报告所在样本及字段。重采样必须显式请求并记录。
5. 缺少标签允许读入、绘图、导出。进入 CARS 或回归前检查标签、样本数与分组数。训练应给出“缺少实测标签”或“样本不足”等具体原因。

### 标签与评估

- 数学合成数据使用 synthetic_ssc_proxy。真实测量的 ssc_brix 单位为 °Brix。不得将模拟值改名当作实测值。
- 同一果实的重复测量必须在同一侧。按批次评估时还需保证批次隔离。保存实际划分、选择波长及拟合参数。
- 训练所需的缩放、特征选择和调参在训练数据内拟合。最终验证集只用于最终评价。缺失标签不能填 0。
- 新旧指标只有在样本划分、计算公式和拟合边界一致时才可比较。修正验证方法后另建基线，保存旧版本的计算说明。

## 兼容策略

优先扩展读取器。暂时保持 Run v1 文件、CSV 头、现有 CLI 参数与旧工作流 v3 文件可读。新增标准化字段先存在于内存，输出新格式前准备旧文件读取测试和双向样例。旧数据无法确定的几何、单位和来源应记为未知，禁止按当前默认值补写历史实验。
