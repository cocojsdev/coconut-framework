# AGENTS.md

这份文档是给 Codex 和其他编码智能体使用的项目工作指南。目标是让智能体在以后进入本仓库时，能快速理解项目结构、常用命令、代码边界和本地约定。

## 项目概览

`coconut-framework` 是一个基于 pnpm 的 monorepo，用于开发一套装饰器驱动的前端框架。框架目标是帮助开发者构建高内聚、低耦合的 Web 应用，核心能力包括组件化、依赖注入、路由、全局状态和视图层装饰器。

仓库中同时包含 Coconut 自身包，以及一组基于 React 18.2.0 裁剪和适配的运行时包：

- Coconut 运行时和框架包：`coco-mvc`、`coco-view`、`coco-render`、`coco-router`、`coco-ioc-container`、`shared`。
- 工具链包：`coco-cli`、`coco-compiler`、`coco-bundle-rollup`、`coco-bundle-webpack`。
- React 派生包：`react`、`react-dom`、`react-reconciler`、`react-shared`。

包管理器使用 `pnpm@12.18.0`。Node.js 使用 18 LTS 或更高版本。

## 仓库结构

- `packages/*/src`：各 package 源码。
- `packages/*/test`：多数 package 的 Jest 测试。
- `packages/*/src/__tests__`：少量 package 的源码邻近测试。
- `packages/coco-cli/e2e`：CLI 生成应用相关的 Playwright 端到端测试。
- `scripts/build`：库构建和类型声明构建脚本。
- `scripts/jest`：Jest 配置和 transform。
- `types`：共享的 ambient 类型声明。
- `dist` 和 `dts-tmp` 是生成产物。除非用户明确要求修改生成文件，否则不要手动编辑。

## 各包职责

- `@cocojs/mvc`：公共运行时入口、面向装饰器的框架 API、JSX runtime 导出。
- `coco-view`：视图装饰器和视图层行为，例如 reactive、refs、storage helpers、bind、memoized。
- `coco-render`：渲染集成和生命周期相关逻辑。
- `coco-router`：路由装饰器和客户端路由实现。
- `coco-ioc-container`：IoC 容器、元数据、装饰器注册、注入、scope、qualifier 和生命周期钩子。
- `@cocojs/compiler`：基于 TypeScript compiler API 的组件和装饰器转译器。
- `@cocojs/bundle-rollup`：用于 Coco 应用/库的 Rollup 打包器。
- `@cocojs/bundle-webpack`：Webpack 打包器和 dev-server 集成。
- `@cocojs/cli`：`coco` 命令入口，负责串联 runtime config 和各类打包器。
- `react`、`react-dom`、`react-reconciler`、`react-shared`：本项目适配后的 React 运行时片段。

## React 派生代码约定

React 相关包基于 React 18.2.0，参考 `CONTRIBUTING.md` 中提到的 `cocojs-use` 分支。

本地差异需要特别注意：

- 没有引入 scheduler 相关源码，调度逻辑简化为围绕 `setTimeout` 实现。
- 没有引入 concurrent mode 和 lane 相关源码。
- 没有引入 hooks 相关源码。
- 生命周期命名已适配为以 `view` 开头。

修改 React 派生文件时，应保持改动尽量小，并兼容以上裁剪约束。优先沿用附近的 React 风格结构，不要轻易引入新的抽象。

## 常用命令

安装依赖：

```sh
pnpm install
```

构建正式包和类型声明：

```sh
pnpm run build
```

构建测试目标包和类型声明：

```sh
pnpm run build:test
```

运行全部 Jest 测试：

```sh
pnpm run test:all
```

运行完整验证流程，包括 Playwright：

```sh
pnpm run test
```

格式化文件：

```sh
pnpm run prettier
```

检查格式：

```sh
pnpm run prettier:check
```

只运行 Playwright e2e：

```sh
pnpm run playwright
```

## 测试选择策略

先运行最小但有意义的测试，再根据影响范围扩大验证。

- Coconut 运行时测试：

```sh
pnpm run build:test
pnpm run test:coconut
```

- 工具链、compiler、bundler 测试：

```sh
pnpm run build:test
pnpm run test:tools
```

- React 运行时测试：

```sh
pnpm run build:test
pnpm run test:react
```

- CLI/e2e 测试：

```sh
pnpm run playwright
```

Jest 配置会把部分包导入映射到已构建的 `dist` 文件，因此很多 Jest 测试在运行前需要先执行 `pnpm run build:test`。Playwright 不需要提前运行 `pnpm run build:test`，因为它有自己的 global setup，并使用生产包进行测试。

## 代码风格

- Prettier 配置：使用分号、单引号、ES5 可用位置保留 trailing comma、`printWidth` 为 120、`tabWidth` 为 4。
- 仓库中同时存在 JavaScript 和 TypeScript。编辑时跟随当前文件风格。
- 优先做小而局部的修改，保持 package 边界清晰。
- 源码改动放在 `src`，测试放在对应 package 的 `test` 或 `__tests__` 目录。
- 不要改写生成目录和产物，例如 `dist`、`dts-tmp`、`tsconfig.tsbuildinfo`、Playwright report、test result，除非用户明确要求。
- 修复窄问题时避免顺手做大范围重构。
- 只在控制流或框架不变量不够直观时添加简短注释。

## 依赖和构建注意事项

- workspace 包引用使用 `workspace:*`。
- 类型声明由 TypeScript 和 API Extractor 在 `scripts/build/build-dts.js` 中组合生成。
- `NODE_ENV=test` 会改变部分 package 的类型声明构建目标。
- `@cocojs/mvc` 的 `.` 和 `./jsx-runtime` 都从同一个构建入口导出。
- 工具链测试经常通过 `moduleNameMapper` 引用构建后的包；修改 compiler、bundler 或 runtime 导出后需要重新构建。

## 智能体验证要求

修改代码时，根据风险和影响范围选择验证命令：

- 单个 package 行为：运行 `pnpm run build:test`，再运行对应 package 所属的 Jest 命令。
- compiler 或 bundler 行为：运行 `pnpm run build:test` 和 `pnpm run test:tools`。
- 公共运行时、装饰器、渲染、路由行为：运行 `pnpm run build:test` 和 `pnpm run test:coconut`。
- CLI 应用生成或浏览器行为：运行 `pnpm run playwright`，无需提前运行 `pnpm run build:test`。
- 跨 package 导出或类型声明形状：运行 `pnpm run build`。

如果受环境限制无法运行某个命令，需要在最终回复中明确说明失败或跳过的具体命令。

## 智能体工作流

1. 开始前先查看 `git status --short`，不要覆盖用户已有的无关改动。
2. 搜索优先使用 `rg` 或 `rg --files`。编辑前先阅读最近的 package README、配置和测试。
3. 判断改动影响的是源码、构建脚本、生成声明、测试，还是 e2e 行为。
4. 测试应放在拥有该行为的 package 附近。
5. 先运行最小验证命令；如果发现失败或跨包影响，再扩大验证范围。
6. 每次提交前都要先运行 `pnpm run prettier` 格式化本次改动的文件，确认格式通过后再提交。
7. 最终回复中说明修改文件和验证结果。如果执行了 stage 或 commit，需要按 Codex 约定输出对应 git directive。

## 前端和浏览器相关工作

当改动影响生成应用、浏览器运行时、DOM 行为、路由、事件或视觉输出时：

- 优先使用 `packages/coco-cli/e2e` 中已有的 Playwright 测试。
- 如果需要验证本地页面、`localhost`、`127.0.0.1` 或 `file://`，使用 Codex in-app Browser plugin。
- 对用户可见的交互变更，不要只依赖静态代码检查。

## 发布说明

本仓库使用 Changesets。只有当用户要求发布、版本变更，或任务明确需要可发布的包元数据时，才添加 changeset。版本策略遵循 `CONTRIBUTING.md` 中当前 beta 阶段的说明。
