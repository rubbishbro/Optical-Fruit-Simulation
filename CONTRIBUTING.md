# 参与 Fruitsim · Contributing to Fruitsim

欢迎用中文或英文交流。反馈一个具体的教学难点、核对公式或改进课程说明都很有帮助。

- [课堂反馈 · Lesson feedback](https://github.com/rubbishbro/Optical-Fruit-Simulation/issues/new?template=lesson.yml)
- [程序问题 · Bug report](https://github.com/rubbishbro/Optical-Fruit-Simulation/issues/new?template=bug.yml)

## 第一次参与 · First contributions

1. 在[在线课堂](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/pca)选择一节课，复制地址，并记下样本、波长和步骤。链接只记录课程。
2. 例如在 PCA 中选择 `SM-F00001`、840 nm，核对中心化读数。如果解释不够清晰，请说明容易引起误解的地方和你希望看到的例子。
3. 改动说明文字时，请检查[中文](README.md)与[英文](README.en.md)入口。涉及公式时，注明变量、单位和参与拟合的样本范围。

Start with a specific classroom question. Include the lesson URL and the selected sample, wavelength or step. Links identify the lesson only. For formula changes, describe the units and the data used for fitting. Please keep both README files consistent when changing shared instructions.

## 验证改动 · Check your changes

从仓库根目录选择相关检查。Run the checks relevant to your change from the repository root.

**Studio** · Node.js 22

```sh
cd apps/fruitsim_studio
npm ci
npm run build
npm test
```

导航改动请打开 `static/index.html#lab/cars`，检查桌面与窄屏布局，切换课程并重新打开地址。用盲选模式确认选择前不会显示留出结果。浏览器测试的依赖见[实验手册](apps/fruitsim_studio/README.md#复验和依赖)。

For navigation changes, test a direct lesson link and a narrow viewport. With Playwright and Chrome available, run `node navigation-test.cjs` and `node ml-test.cjs`. Use `npm run build -- --static` to reproduce the hosted build.

**CPU and Python** · [Build dependencies](docs/cli.md)

```sh
cmake -S . -B build -DFRUITSIM_BUILD_TESTS=ON
cmake --build build --parallel
ctest --test-dir build --output-on-failure
python3 -m pip install './python[visualize]'
FRUITSIM_CLI="$PWD/build/apps/fruitsim_cli/fruitsim_cli" python3 -m unittest discover -s python/tests -v
```

## 提交前 · Before opening a pull request

- 说明改动目的与验证结果。界面变化可附截图。Explain the classroom or engineering problem, what you changed and how you tested it.
- 光学模拟和 ML 合成标签有独立来源。数值变化请提供原因和可复算的例子。Keep physical data and synthetic ML targets distinct. Explain numerical changes with a reproducible example.
- 请勿提交学生信息、原始私有数据、本机路径、生成的 Run 或构建目录。Exclude student information, private datasets, local paths, generated Runs and build output.
