// Project the Exact3 Contract syntax tree into data for the browser host.
// Keep source positions alongside the attributes that own them.
use contract_syntax::*;
use serde_json::{json, Value as V};

fn expr(e: &Expr) -> V {
    use Expr::*;
    match e {
        Number(n, _) => json!(n),
        Str(s, _) => json!(s),
        Bool(b, _) => json!(b),
        None(_) => V::Null,
        Ident(s, _) => json!(["id", s]),
        Member(o, k, _) => json!(["get", expr(o), k]),
        Template(parts, _) => json!([
            "text",
            parts
                .iter()
                .map(|p| match p {
                    TemplatePart::Text(t) => json!(t),
                    TemplatePart::Expr(e) => expr(e),
                })
                .collect::<Vec<_>>()
        ]),
        List(xs, _) => json!(["list", args(xs)]),
        Some(e, _) | Typed(e, _, _) => expr(e),
        Unary(op, e, _) => json!([format!("{op:?}"), expr(e)]),
        Binary(op, a, b, _) => json!([format!("{op:?}"), expr(a), expr(b)]),
        Ternary(c, a, b, _) => json!(["if", expr(c), expr(a), expr(b)]),
        Call(name, xs, span) => json!(["call", name, args(xs), span.line, span.col]),
        NamedArg(n, x, _) => json!(["named", n, expr(x)]),
        RecordUpdate { base, fields, .. } => json!(["update", expr(base), args(fields)]),
        Match {
            subject,
            var,
            some,
            none,
            ..
        } => json!(["match", expr(subject), var, expr(some), expr(none)]),
        Arrow { params, body, .. } => json!(["fn", params, expr(body)]),
        Let {
            name, value, body, ..
        } => json!(["let", name, expr(value), expr(body)]),
        _ => panic!("unsupported expression {e:?}"),
    }
}
fn args(es: &[Expr]) -> Vec<V> {
    es.iter().map(expr).collect()
}
fn attrs(xs: &[Attr]) -> Vec<V> {
    xs.iter()
        .map(|x| json!([x.name, expr(&x.value), x.span.line, x.span.col]))
        .collect()
}
fn nodes(xs: &[Node]) -> Vec<V> {
    use Node::*;
    xs.iter()
        .map(|x| match x {
            Element {
                tag,
                positional,
                attrs: a,
                children,
                span,
                ..
            } => json!([
                "element",
                tag,
                args(positional),
                attrs(a),
                nodes(children),
                span.line,
                span.col
            ]),
            Use {
                name,
                args: a,
                children,
                span,
                ..
            } => json!(["use", name, attrs(a), nodes(children), span.line, span.col]),
            When {
                cond,
                then,
                otherwise,
                ..
            } => json!(["if", expr(cond), nodes(then), nodes(otherwise)]),
            Each {
                var,
                index,
                list,
                key,
                body,
                ..
            } => json!(["for", var, index, expr(list), expr(key), nodes(body)]),
            Match {
                subject,
                some,
                none,
                ..
            } => json!(["match", expr(subject), some.0, nodes(&some.1), nodes(none)]),
            Children { .. } => json!(["slot"]),
            Empty(_) => json!(["empty"]),
            _ => panic!("unsupported view {x:?}"),
        })
        .collect()
}
fn statements(xs: &[Stmt]) -> Vec<V> {
    use Stmt::*;
    xs.iter()
        .map(|s| match s {
            Assign {
                target, expr: e, ..
            } => json!(["set", target, expr(e)]),
            Let { name, expr: e, .. } => json!(["let", name, expr(e)]),
            Send {
                target,
                source,
                args: a,
                ..
            } => json!(["send", target, source, args(a)]),
            Refresh { target, .. } => json!(["refresh", target]),
            If {
                cond,
                then,
                otherwise,
                ..
            } => json!(["if", expr(cond), statements(then), statements(otherwise)]),
            Match {
                subject,
                some,
                none,
                ..
            } => json!([
                "match",
                expr(subject),
                some.0,
                statements(&some.1),
                statements(none)
            ]),
            Command { name, args: a, span }
            | Call {
                action: name,
                args: a,
                span,
                ..
            } => json!(["call", name, args(a), span.line, span.col]),
            _ => panic!("unsupported action {s:?}"),
        })
        .collect()
}
fn ty(t: &TypeExpr) -> V {
    match t {
        TypeExpr::Named(n, _) => json!(n),
        TypeExpr::List(..) => json!([]),
        TypeExpr::Option(..) => V::Null,
        TypeExpr::Action(..) => json!("action"),
        _ => panic!("unsupported type {t:?}"),
    }
}
fn params(ps: &[Param]) -> Vec<&str> {
    ps.iter().map(|p| p.name.as_str()).collect()
}
fn main() {
    let mut app =
        json!({"sources":{},"types":{},"functions":{},"components":{},"styles":{},"frames":{},"routes":[]});
    for path in std::env::args().skip(1) {
        let src = std::fs::read_to_string(&path).unwrap();
        let file = parse(&src).unwrap_or_else(|e| panic!("{path}: {e}"));
        for source in file.sources {
            app["sources"][&source.name] = json!(params(&source.params));
        }
        if let Some(nav) = file.routes {
            app["routes"] = json!(nav
                .rows
                .iter()
                .map(|r| json!({"name":r.name,"path":r.pattern,"tab":r.tab,"parent":r.parent}))
                .collect::<Vec<_>>());
        }
        for s in file.shapes {
            for f in s.fields {
                app["types"][&s.name][&f.name] = ty(&f.ty);
            }
        }
        for f in file.fns {
            app["functions"][&f.name] = json!([params(&f.params), expr(&f.body)]);
        }
        for s in file.styles {
            app["styles"][&s.name] = json!(attrs(&s.attrs));
        }
        for k in file.keyframes {
            app["frames"][&k.name] = json!(k
                .frames
                .iter()
                .map(|f| json!([f.selectors, attrs(&f.attrs)]))
                .collect::<Vec<_>>());
        }
        for c in file.components {
            let mut out = json!({"params":{},"state":{},"derive":{},"actions":{},"resources":{},"mutations":{},"tasks":{},"view":nodes(&c.view),"file":path});
            for p in &c.props {
                out["params"][&p.name] = p.ty.as_ref().map(ty).unwrap_or_default();
            }
            for s in &c.states {
                out["state"][&s.name] = json!([expr(&s.expr), c.persists(&s.name)]);
            }
            for d in &c.derives {
                out["derive"][&d.name] = expr(&d.expr);
            }
            for a in &c.actions {
                out["actions"][&a.name] = json!([params(&a.params), statements(&a.body)]);
            }
            for r in &c.resources {
                out["resources"][&r.name] = json!([
                    r.source,
                    args(&r.args),
                    ty(&r.shape),
                    r.placeholder.as_ref().map(|p| args(&p.args)),
                    r.gate.as_ref().map(expr)
                ]);
            }
            for m in &c.mutations {
                out["mutations"][&m.name] = json!([
                    m.refreshes.iter().map(|p| &p.0).collect::<Vec<_>>(),
                    m.then.as_ref().map(|p| &p.0),
                    format!("{:?}", m.mode)
                ]);
            }
            for t in &c.tasks {
                out["tasks"][&t.name] = json!([
                    format!("{:?}", t.kind),
                    t.gate.as_ref().map(expr),
                    t.key.as_ref().map(expr),
                    expr(&t.timer.0),
                    t.timer.1
                ]);
            }
            app["components"][&c.name] = out;
        }
    }
    println!("{app}");
}
