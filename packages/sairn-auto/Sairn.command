#!/bin/zsh -f
# Foreground only. No automatic wallet access, package downloads, edits to client settings or remembered network.
set -eu
cd -q "${0:A:h}"
unset NODE_OPTIONS NODE_PATH
runtime="$(command -v node || true)"
for candidate in "$HOME"/.nvm/versions/node/v24.*/bin/node(NnOn) "$runtime" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x "$candidate" ]] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    runtime="$candidate"
    break
  fi
  runtime=""
done
if [[ -z "$runtime" || ! -d node_modules ]]; then
  print -r -- "请先在 Sairn 工作树安装项目依赖和 Node.js 24。"
  if [[ -t 0 && -t 1 ]]; then
    read -r 'answer?错误码 RUNTIME。按回车退出 > ' || true
  fi
  exit 1
fi
print -r -- "Sairn 个人交易 · 请本人选择网络。输入 0 退出。"
print -r -- "M  主网 mainnet（真实资金）"
print -r -- "T  测试网 testnet（测试币）"
while true; do
  read -r 'answer?输入 M、T 或 0 > ' || exit 0
  case "${answer:l}" in
    m|mainnet|主网) network=mainnet; print -r -- "已选主网 mainnet（真实资金）"; break ;;
    t|testnet|测试网) network=testnet; print -r -- "已选测试网 testnet（测试币）"; break ;;
    0|q|退出) exit 0 ;;
    *) print -r -- "未选择网络。请输入 M 选择主网，T 选择测试网，或 0 退出。" ;;
  esac
done
print -r -- "1  绑定并启动本机 MCP（Claude Code、桌面版、Codex 等）"
print -r -- "2  绑定并启动，同时允许私有起草（ChatGPT 专用隧道，需逐次同意数据请求）"
print -r -- "3  查看本地状态（运行时请到原窗口操作）"
print -r -- "4  已在 Sairn 撤权，核实后删除本机 API 钱包"
print -r -- "5  保留 API 钱包，重新确认本次运行的金额上限并启动"
while true; do
  read -r 'choice?输入 1、2、3、4、5 或 0 退出 > ' || exit 0
  case "${choice:l}" in
    1) args=(setup); break ;;
    2) args=(setup --allow-preview); break ;;
    3) args=(status); break ;;
    4) args=(disconnect); break ;;
    5) args=(session); break ;;
    0|q|退出) exit 0 ;;
    *) print -r -- "未选择操作。请输入菜单编号或 0 退出。" ;;
  esac
done
exec "$runtime" --experimental-strip-types --disable-warning=ExperimentalWarning src/cli/personal.ts --wait-on-error "${args[@]}" --network "$network"
