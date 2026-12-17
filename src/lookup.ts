// External actions have fixed HTTPS destinations. Never treat a selection as a URL to open.
export function lookupUrl(kind: "search" | "translate", input: string) {
  const text = input.trim();
  if (!text || text.length > 1500) throw Error("请选用 1–1500 个字符进行联网查询");
  const url = new URL(
    kind === "search" ? "https://www.bing.com/search" : "https://translate.google.com/",
  );
  if (kind === "search") url.searchParams.set("q", text);
  else {
    url.searchParams.set("sl", "auto");
    url.searchParams.set("tl", /[\u3400-\u9fff]/.test(text) ? "en" : "zh-CN");
    url.searchParams.set("text", text);
    url.searchParams.set("op", "translate");
  }
  return url.href;
}
