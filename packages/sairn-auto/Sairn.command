#!/bin/zsh -f
# Foreground only. No automatic wallet access, package downloads, edits to client settings or remembered network.
set -eu
cd -q "${0:A:h}"
unset NODE_OPTIONS NODE_PATH
# Only tunnel-client needs its own runtime settings. Never pass them to probes, Claude or the signer.
drop_tunnel_settings() {
  unset -m 'CONTROL_PLANE_*' 'TUNNEL_CLIENT_*' 'CLOUDFLARED_*' 'MCP_*' 'OPENAI_API_KEY' || true
}
runtime="$(command -v node || true)"
for candidate in "$HOME"/.nvm/versions/node/v24.*/bin/node(NnOn) "$runtime" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x "$candidate" ]] && (drop_tunnel_settings; "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'); then
    runtime="$candidate"
    break
  fi
  runtime=""
done
target=""
entry=src/cli/personal.ts
launcher=src/cli/personal-launch.ts
if [[ -z "$runtime" || ( "$entry" == *.ts && ! -d node_modules ) || ( "$entry" == *.mjs && ! -f "$entry" ) ]]; then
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
print -r -- "6  重新确认本次金额上限并启动，同时允许 ChatGPT 私有起草"
print -r -- "已有运行中的执行器？在这个新窗口选客户端，原窗口保持打开。"
print -r -- "C  启动 Claude Code 专用会话    D  复制 Claude Desktop 配置"
print -r -- "G  启动 ChatGPT 私有隧道（需在原窗口选择 2 或 6）"
while true; do
  read -r 'choice?输入 1–6、C、D、G 或 0 退出 > ' || exit 0
  case "${choice:l}" in
    1) args=(setup); break ;;
    2) args=(setup --allow-preview); break ;;
    3) args=(status); break ;;
    4) args=(disconnect); break ;;
    5) args=(session); break ;;
    6) args=(session --allow-preview); break ;;
    c|claude) target=claude; break ;;
    d|desktop) target=desktop; break ;;
    g|chatgpt) target=chatgpt; break ;;
    0|q|退出) exit 0 ;;
    *) print -r -- "未选择操作。请输入菜单编号或 0 退出。" ;;
  esac
done
node_args=(--experimental-strip-types --disable-warning=ExperimentalWarning)
if [[ "$target" != chatgpt ]]; then
  drop_tunnel_settings
fi
if [[ -z "${target:-}" ]]; then
  exec "$runtime" "${node_args[@]}" "$entry" --wait-on-error "${args[@]}" --network "$network"
fi

finish() {
  print -r -- "$2"
  if [[ -t 0 && -t 1 ]]; then
    read -r 'answer?按回车退出 > ' || true
  fi
  exit "$1"
}

# Keep the controlling terminal free to reject or stop. The helper never launches a program or returns shell source.
if ! payload=$(drop_tunnel_settings; "$runtime" "${node_args[@]}" "$launcher" "$network" "$target"); then
  finish 1 "$payload"
fi
print -r -- "已核对 $network 的本机执行器。登录和客户端连接仍需在客户端核对。"
# A Finder launch need not see the same PATH as an interactive shell.
resolve_client() {
  local tool="$1" binary
  for binary in "${commands[$tool]-}" "$HOME/.local/bin/$tool" "${runtime:h}/$tool" "/opt/homebrew/bin/$tool" "/usr/local/bin/$tool"; do
    if [[ "$binary" == /* && -f "$binary" && -x "$binary" ]]; then
      print -r -- "$binary"
      return 0
    fi
  done
  return 1
}
case "$target" in
  claude)
    binary=$(resolve_client claude) || finish 1 "CLAUDE_MISSING · 请安装 Claude Code，或从已安装的终端运行 Sairn.command。"
    print -r -- "只在本次 Sairn · $network 会话中输入 /mcp，核对 sairn-personal-$network。"
    print -r -- "先发送「只用 Sairn 的 get_status 核对网络和未明请求，不下单」。若登录过期，请本人在普通终端运行 claude auth login。"
    # NUL-separated argv preserves the empty --tools argument and spaces in absolute paths.
    flags=("${(@0)payload}")
    (( ${#flags} > 1 )) && [[ "$flags[1]" == --restricted ]] || finish 1 "CLIENT_CONFIG · 请核对客户端版本。"
    cd -q "$HOME"
    PATH="${runtime:h}:$PATH" "$binary" "${flags[@]}" || finish 1 "CLAUDE_EXIT · 请检查登录和 Claude Code 版本。不要删除启动参数。"
    ;;
  desktop)
    print -r -- "$payload" | /usr/bin/pbcopy || finish 1 "COPY_FAILED · 在原窗口输入 desktop 手动复制。"
    finish 0 "已复制。请在 Claude Desktop → Settings → Developer → Edit Config 合并 mcpServers 中的 sairn-personal-$network 一项。保留已有配置，完全退出后重启。不要发给 AI。"
    ;;
  chatgpt)
    binary=$(resolve_client tunnel-client) || finish 1 "TUNNEL_MISSING · 请先安装 OpenAI tunnel-client，或使用 Sairn 网页起草。"
    print -r -- "仅限本人专用隧道。默认配置需在隧道客户端环境提供 CONTROL_PLANE_API_KEY。不要交给 Sairn 或 AI。"
    print -r -- "保持窗口开启。在 ChatGPT → Plugins → Add custom MCP server → Tunnel 选择专用隧道。仅有 5 个查询和起草工具，逐次同意数据访问。"
    print -r -- "首次配置请回到原执行器输入 chatgpt，按指引创建此网络的专用配置。"
    unset TUNNEL_CLIENT_CONFIG TUNNEL_CLIENT_PROFILE TUNNEL_CLIENT_PROFILE_FILE CONTROL_PLANE_TUNNEL_ID MCP_COMMAND MCP_SERVER_URL
    flags=("${(@0)payload}")
    (( ${#flags} > 3 )) && [[ "$flags[1]" == --profile && "$flags[2]" == "sairn-personal-$network-preview-"* && "$flags[3]" == --mcp.command && "$flags[4]" == *" --access preview" ]] || finish 1 "CLIENT_CONFIG · 请核对私有客户端版本。"
    "$binary" run "${flags[@]}" || finish 1 "TUNNEL_EXIT · 在原窗口输入 chatgpt 查看配置步骤，核对本次绑定的专用配置、工作区权限和运行凭据。勿分享日志。"
    ;;
esac
