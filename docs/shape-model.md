# StatisticalFujiShape 数据、方法与使用边界

## 数据来源

统计形状模型使用 Zenodo 记录
[3D high-resolution point cloud of apple shapes and UAV videos in apple orchards](https://doi.org/10.5281/zenodo.15635995)
中的 `LabDataset.zip`。记录由 Wang、Jia、Cao、Kooistra、Lau Sarmiento、Wang 和 Valente 发布，
许可为 CC BY 4.0。压缩包 MD5 为 `dee3f690c983fdceb0332000eb9d1ed2`，包含
`apple2.ply` 至 `apple101.ply` 共 100 个已对齐的实验室扫描点云。

Zenodo 记录没有声明 cultivar。`StatisticalFujiShape` 是项目要求的建模层名称，不代表该数据已经
被证实为 Fuji。所有模型 artifact 写入：

```text
cultivar_label_requested: Fuji
cultivar_status: unverified_in_source_record
```

获得论文补充材料、实验记录或作者确认前，不得将输出描述为经过验证的 Fuji 统计形状。

## 为什么不能直接对 PLY 顶点做 PCA

各 PLY 文件的顶点数量不同，点的数组索引也不是解剖学 correspondence。直接补齐数组或按索引
拼接后做 PCA 会把扫描采样顺序当成果实形变，物理意义错误。当前流程将每个点云转换到共同的
Fibonacci 球面方向网格：

1. 读取 binary little-endian 或 ASCII PLY 的 `x/y/z`。
2. 使用各坐标轴 robust quantile bounds 的中点进行平移对齐，不做尺寸归一化，因此实际尺寸变化
   保留在 PCA 中。
3. 将原始坐标从 m 转成 mm。
4. 对每个共同方向查询点云单位方向上的近邻，以逆角距离加权得到 radial surface。
5. 所有样本得到相同长度、相同方向语义的 radius vector。
6. 对 sample-by-direction 矩阵做 SVD/PCA。
7. 每个保存的 deformation mode 表示该主成分的一个标准差形变，随机系数采用标准正态分布并
   默认截断到正负 3 sigma。
8. 对共同方向做凸包三角化，平均形状和所有随机实例共享封闭网格拓扑。

该方法假设苹果表面相对于所选中心是 star-shaped。深凹、遮挡、离群点及扫描不完整会影响 radial
重建；模型 manifest 保存训练参数以便复现和比较。

## 下载与训练

原始数据约 4.77 GB，不纳入 Git。下载、校验并解压：

```bash
mkdir -p data/external/zenodo_15635995
curl -L --continue-at - \
  --output data/external/zenodo_15635995/LabDataset.zip \
  https://zenodo.org/api/records/15635995/files/LabDataset.zip/content

echo "dee3f690c983fdceb0332000eb9d1ed2  data/external/zenodo_15635995/LabDataset.zip" \
  | md5sum --check

unzip data/external/zenodo_15635995/LabDataset.zip \
  -d data/external/zenodo_15635995
```

使用 Python 3.11 环境训练 2048 个表面方向和 8 个 PCA modes：

```bash
env PYTHONNOUSERSITE=1 PYTHONPATH=python \
  python \
  -m fruitsim_shape train \
  --input-dir data/external/zenodo_15635995/LabDataset \
  --output data/shape_models/generated/statistical_fuji_shape_v1.json \
  --input-unit m --directions 2048 --modes 8 \
  --neighbors 12 --max-points 300000
```

模型 JSON 包含数据 DOI、许可、archive checksum、实际样本文件、中心、共同 directions、平均半径、
PCA eigenvalues/deformations、explained variance 和三角形 topology。

## 产生随机苹果

仓库已经包含由上述 100 个点云和参数训练得到的约 0.55 MB artifact：
`data/shape_models/statistical_fuji_shape_zenodo_v1.json`。它使用 2048 个表面方向、4092 个三角形和
8 个 PCA modes，累计解释训练集中约 88.31% 的 radial-shape variance。

```bash
env PYTHONNOUSERSITE=1 PYTHONPATH=python \
  python \
  -m fruitsim_shape sample \
  --model data/shape_models/statistical_fuji_shape_zenodo_v1.json \
  --output results/shapes/random_apple_seed_42.ply \
  --seed 42 --modes 8 --sigma-clip 3
```

相同模型、seed、mode count 和 sigma clip 会产生相同网格。Python API 还提供
`ShapeInstance.inset_vertices_mm(thickness)`，可生成简单径向内缩的 skin/flesh 分界面。

### 参数化端到端 3D 演示

`scripts/figures/random_apple_3d_demo.py` 会执行模型加载、固定 seed 重复性、顶点/三角形、正半径和
1 mm skin inset 检查，导出 PLY，并打开可旋转缩放的 Matplotlib 3D 窗口：

```bash
python \
  scripts/figures/random_apple_3d_demo.py \
  --seed 42 --sample-id 0 --modes 8 --sigma-clip 3 \
  --skin-thickness-mm 1 \
  --output results/shapes/random_apple_seed42.ply
```

无图形界面的自动 smoke test 可增加：

```bash
--no-show --screenshot results/shapes/random_apple_seed42.png
```

## 与 Monte Carlo 和 GUI 的关系

Python 和 C++ 均可采样统计形状。C++ 通过 Philox 随机数复现采样。运行
[`mesh_pencil_detector.json`](../configs/mesh_pencil_detector.json) 时，CPU 使用
`MeshGeometry` 的两张闭合三角网格进行求交。模型顶点采用局部坐标，加载器把外表面整体平移到
`domain.center_mm` 指定的世界位置。内表面沿指向
`center_mm` 的径向将顶点内移 `skin_thickness_mm`。这个厚度沿径向度量，与沿表面法线
度量的厚度可能不同。区域 0 在内表面以内，区域 1 在两张表面之间。

非零中心的旧配置重跑时，两层都会移动。光源和探测器保持各自的世界坐标。
若要整体平移实验，应同步移动光源、瞄准点和探测器。快照的 `domain.surfaces` 已包含
内外层世界坐标和三角形索引，重载时直接使用。它与 `domain.model` 只能选一个。
`model_sha256` 记录采样时模型文件的摘要，重放快照无需原模型。

网格的包围半径取外表面顶点到中心的最大距离，用于计分尺度。光子跨界位置由三角形求交确定。
运行后可以在输出目录检查 `outer_mesh.ply`、`inner_mesh.ply` 和 `manifest.json` 的
`transport_geometry`。选用 `layered_sphere` 时，显示统计外形不会改变解析球面的输运边界。

CUDA 目前仅支持分层球。对强凹面、薄层和自相交网格的适用性仍需独立验证。
