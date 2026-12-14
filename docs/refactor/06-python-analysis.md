# Python 分析链路 P4–P5

## 先选光谱，再决定是否训练

`fruitsim_ml.workflow` 仍提供旧版公开接口。读取、预处理比较和绘图都允许无标签数据。工作流在启动第一个阶段前检查目标与分组。Run v1 检查完成状态、产物登记和文件摘要。教学导出沿用旧版目录结构。实验 v2 先经过原有的表格、来源、单位和波长网格校验。

| 输入 | 默认通道 | 可显式选择的其他通道 | 监督目标 |
|---|---|---|---|
| 数学 Run | synthetic_reflectance | absorption、reduced_scattering | synthetic_ssc_proxy |
| 教学导出 | synthetic_reflectance | 仅使用文件中已有的列 | synthetic_ssc_proxy |
| 物理 Run | detector_reflectance | total_reflectance、detected_weight、detection_efficiency、detected_penetration_mean_mm、flesh_path_fraction | 无 |
| 实验 v2 | 只在声明单一通道时自动选取 | measured_reflectance、measured_transmittance、absorption、reduced_scattering | ssc_brix，单位 °Brix |

物理总反射率来自已登记的 C++ summary.csv。探测器响应来自物理 Run 光谱表。接收权重为权重和，随发射量变化。吸收和约化散射系数使用 mm⁻¹。多个组织需指定 tissue。保留样本表顺序，按测量编号对齐，波长升序排列。不做插值、均值填补或隐式通道替换。

```python
from pathlib import Path
from fruitsim_ml.workflow import spectrum_from_run, run_preprocessing_comparison

run = Path("runs/physical")
detector = spectrum_from_run(run)
total = spectrum_from_run(run, quantity="total_reflectance")
comparison = run_preprocessing_comparison(detector, [["raw"], ["snv"]])
```

用于已有实测规范表的命令如下。将路径替换为实际数据目录。仓库中的 pending 清单不含已接收的实测表。

```bash
fruitsim-ml visualize-run --run-dir DATASET --quantity measured_reflectance --tissue flesh --output figures
fruitsim-ml run-workflow --run-dir DATASET --quantity measured_reflectance --tissue flesh --output experiment
```

样本表缺少部分目标时，矩阵保留所有选定测量，y 为 None，target_status 为 partial。部分标签不会自动筛成训练子集。重复测量优先按批次分组，没有批次时按果实或样本分组。同一果实跨组、单一分组、训练折不足两个样本都会报错。含分组的监督工作流需要至少三个独立组，才能同时保留外部留出组和内部交叉验证组。

## 模块职责

| 模块 | 职责 |
|---|---|
| workflow.py | 公开入口、按阶段执行、模型选择和旧实验回放 |
| workflow_types.py、method_specs.py | 输入输出对象、调用编号、参数校验、阶段约束 |
| preprocessing.py | 共享 SNV 和 SG 数值计算 |
| chemometrics.py | PCA、CARS 各轮与 PLSR 的数组计算 |
| supervision.py | 标签、分组和校准集内部折检查 |
| methods.py、teaching.py | 将数值结果组装为工作流输出和 v3 教学事件 |
| experiments.py | v3 读写、缓存与指纹 |
| run_spectra.py | 统一整理 Run、教学和实验光谱 |
| visualize.py | 从上述入口读取并绘图 |
| data.py、features.py、train.py | 原有 v1 长表训练，保留原特征组合和模型产物 |

SNV 沿每条光谱使用总体标准差。零标准差用 1 作除数。训练预设的 SG 平滑自动缩窗，少于 5 列时保留原值。工作流显式窗口必须为可用的奇数，超宽时报错。

## 两个会改变结果的修复

1. 旧 CARS 计算折预测时传入全部列，删除波长后仍可能重复得到同一误差。新建实验用 cv_scope=current 评估当轮子集。PipelineEngine.replay 对缺少该参数的旧实验使用 legacy_full，保留历史计算口径。两种模式在缓存中分离。RMSECV 属于校准集上的选择指标。若要评估完整选波长流程的泛化能力，仍需在每个外层训练折中重新选波长。
2. v1 的 train 命令按校准集 RMSECV 排名。分数相同时按 run_id 打破平局。留出集 RMSEP 仍逐模型报告，不参与选择。cv_folds.csv 新增 cv_fold，校准行记录实际内层验证折序号，留出行为 -1。paper_compatible 按样本随机划分，research 按批次划分。需要批次隔离时使用 research。

## 基准

运行原有 scripts/tests/check_refactor_baseline.py 并指定 --reference docs/refactor/baseline.json。P0 的 B6 显式走 legacy_full，原参考文件不变。新建实验复用同一份样本、种子和划分，单独核对 docs/refactor/cars_current.json 中的每轮误差、所选索引和指标。

| 120 个数学合成样本，种子 1234 | P3g 兼容回放 | P5 默认 |
|---|---:|---:|
| 校准行 / 留出行 | 80 / 40 | 80 / 40 |
| 最终保留波长数 | 11 | 15 |
| 选波长期间最低 RMSECV | 0.057568 | 0.045329 |
| 留出集 RMSE | 0.081378 | 0.085721 |
| 留出集 R² | −1.137761 | −1.372056 |

修正后该样例的留出误差略升。两次留出集 R² 都小于零，预测表现均弱于用该留出集均值作常量预测。本例只验证分析流程，代理目标无实测糖度含义。
