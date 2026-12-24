const DIRECTIVE =
  /^[\s*]*(?:(?:oxlint|eslint)-disable-next-line\s+\S+.*\s--\s+\S|@ts-expect-error|@deprecated\b|\/\s*<reference|[#@]__PURE__|@vite-ignore)/

const noComments = {
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (comment.type === "Shebang" || DIRECTIVE.test(comment.value)) continue
        context.report({ loc: comment.loc, message: "Say it with a name, a type or a function." })
      }
    },
  }),
}

const isHandling = (node) =>
  node.type === "ThrowStatement" ||
  node.type === "CallExpression" ||
  (node.type === "ReturnStatement" && node.argument !== null)

function handlesError(node, visitorKeys) {
  if (isHandling(node)) return true
  if (node.type.includes("Function")) return false
  return (visitorKeys[node.type] ?? [])
    .flatMap((key) => node[key])
    .some((child) => child && handlesError(child, visitorKeys))
}

const noSilentCatch = {
  create(context) {
    const check = (node, body) => {
      if (handlesError(body, context.sourceCode.visitorKeys)) return
      context.report({ node, message: "Report the error, rethrow it or return a fallback." })
    }
    return {
      CatchClause: (node) => check(node, node.body),
      CallExpression({ callee, arguments: [handler] }) {
        if (callee.type !== "MemberExpression" || callee.property.name !== "catch") return
        if (handler?.body?.type === "BlockStatement") check(handler, handler.body)
      },
    }
  },
}

export default {
  meta: { name: "repo" },
  rules: { "no-comments": noComments, "no-silent-catch": noSilentCatch },
}
