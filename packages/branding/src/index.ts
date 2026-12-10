// 产品身份的单一真实源：显示名、应用标识、协议 scheme、仓库与联系方式。
// 原生代码（C#/Swift/NSIS/Gradle）无法引用本包，那边的常量由构建脚本注入或保留字面量。
const branding = {
  brandName: "WeaveTV",
  brandNameLower: "weavetv",
  appId: "local.weavetv.desktop",
  urlScheme: "weavetv",
  repoSlug: "Astonmy/Weave-TV",
  repoUrl: "https://github.com/Astonmy/Weave-TV",
  companyName: "Astonmy",
  contactEmail: "astonmy0916@gmail.com",
  productDescription: "WeaveTV AI creative workspace",
};

export default branding;
