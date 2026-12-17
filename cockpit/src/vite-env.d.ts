// 以字符串形式导入整份 CSS（主题切换用）
declare module '*.css?inline' {
  const css: string;
  export default css;
}
