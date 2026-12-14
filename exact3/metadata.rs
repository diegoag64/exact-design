// Only the ordered service parameters and named routes are needed by the helper.
use contract_syntax::{parse, Param};
use serde_json::json;

fn params(ps: &[Param]) -> Vec<&str> {
    ps.iter().map(|p| p.name.as_str()).collect()
}
fn main() {
    let mut app = json!({"sources":{},"routes":[]});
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
                .map(|r| json!({"name":r.name,"pattern":r.pattern}))
                .collect::<Vec<_>>());
        }
    }
    println!("{app}");
}
