//! Local HTTP bridge between Pixkin and other apps (analogg).
//!
//! Pure std, no tauri dependency: lib.rs wires `Event`s to Tauri events and
//! `Bridge::report` to the `report_pet_state` command. See docs/analogg-bridge.md.
//!
//! Security model: loopback only, every request must carry `X-Pixkin-Client`, and any
//! request with an `Origin` header (i.e. coming from a web page) is refused with 403.
//! No CORS headers are ever sent and preflights are not answered.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const PROTOCOL: u32 = 1;
pub const BASE_PORT: u16 = 47815;
pub const PORT_TRIES: u16 = 10; // 47815..=47824
pub const MAX_REQUEST: usize = 16 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_CONNECTIONS: usize = 32;
const MAX_COUNT: u32 = 9999;
const MAX_STR: usize = 64;

// ---------------------------------------------------------------- events & state

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Agents {
    pub waiting: u32,
    pub error: u32,
    pub done: u32,
    pub idle: u32,
    pub source: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Agents(Agents),
    Summon,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PetState {
    pub pet: String,
    pub name: String,
    pub style: String,
    pub action: String,
    pub seq: u64,
    pub updated_ms: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn clip(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control())
        .take(MAX_STR)
        .collect()
}

pub struct Bridge {
    state: Mutex<PetState>,
    version: String,
    emit: Box<dyn Fn(Event) + Send + Sync>,
}

// ---------------------------------------------------------------- tiny JSON

#[derive(Debug, Clone, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

impl Json {
    pub fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Obj(v) => v.iter().rev().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
}

struct P<'a> {
    b: &'a [u8],
    i: usize,
    depth: usize,
}

impl<'a> P<'a> {
    fn ws(&mut self) {
        while self.i < self.b.len() && matches!(self.b[self.i], b' ' | b'\t' | b'\n' | b'\r') {
            self.i += 1;
        }
    }
    fn eat(&mut self, c: u8) -> Option<()> {
        if self.b.get(self.i) == Some(&c) {
            self.i += 1;
            Some(())
        } else {
            None
        }
    }
    fn lit(&mut self, s: &str, v: Json) -> Option<Json> {
        if self.b[self.i..].starts_with(s.as_bytes()) {
            self.i += s.len();
            Some(v)
        } else {
            None
        }
    }
    fn value(&mut self) -> Option<Json> {
        self.ws();
        match *self.b.get(self.i)? {
            b'{' => {
                self.depth += 1;
                if self.depth > 16 {
                    return None;
                }
                self.i += 1;
                let mut out = Vec::new();
                self.ws();
                if self.eat(b'}').is_none() {
                    loop {
                        self.ws();
                        let k = self.string()?;
                        self.ws();
                        self.eat(b':')?;
                        let v = self.value()?;
                        out.push((k, v));
                        self.ws();
                        if self.eat(b',').is_some() {
                            continue;
                        }
                        self.eat(b'}')?;
                        break;
                    }
                }
                self.depth -= 1;
                Some(Json::Obj(out))
            }
            b'[' => {
                self.depth += 1;
                if self.depth > 16 {
                    return None;
                }
                self.i += 1;
                let mut out = Vec::new();
                self.ws();
                if self.eat(b']').is_none() {
                    loop {
                        out.push(self.value()?);
                        self.ws();
                        if self.eat(b',').is_some() {
                            continue;
                        }
                        self.eat(b']')?;
                        break;
                    }
                }
                self.depth -= 1;
                Some(Json::Arr(out))
            }
            b'"' => self.string().map(Json::Str),
            b't' => self.lit("true", Json::Bool(true)),
            b'f' => self.lit("false", Json::Bool(false)),
            b'n' => self.lit("null", Json::Null),
            b'-' | b'0'..=b'9' => self.number(),
            _ => None,
        }
    }
    fn number(&mut self) -> Option<Json> {
        let s = self.i;
        while self.i < self.b.len()
            && matches!(
                self.b[self.i],
                b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9'
            )
        {
            self.i += 1;
        }
        let t = std::str::from_utf8(&self.b[s..self.i]).ok()?;
        let n: f64 = t.parse().ok()?;
        if n.is_finite() {
            Some(Json::Num(n))
        } else {
            None
        }
    }
    fn hex4(&mut self) -> Option<u32> {
        let h = self.b.get(self.i..self.i + 4)?;
        self.i += 4;
        u32::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()
    }
    fn string(&mut self) -> Option<String> {
        self.eat(b'"')?;
        let mut out: Vec<u8> = Vec::new();
        loop {
            let c = *self.b.get(self.i)?;
            self.i += 1;
            match c {
                b'"' => break,
                b'\\' => {
                    let e = *self.b.get(self.i)?;
                    self.i += 1;
                    let ch = match e {
                        b'"' => '"',
                        b'\\' => '\\',
                        b'/' => '/',
                        b'b' => '\u{8}',
                        b'f' => '\u{c}',
                        b'n' => '\n',
                        b'r' => '\r',
                        b't' => '\t',
                        b'u' => {
                            let mut cp = self.hex4()?;
                            if (0xD800..0xDC00).contains(&cp) {
                                // surrogate pair
                                self.eat(b'\\')?;
                                self.eat(b'u')?;
                                let lo = self.hex4()?;
                                if !(0xDC00..0xE000).contains(&lo) {
                                    return None;
                                }
                                cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
                            }
                            char::from_u32(cp)?
                        }
                        _ => return None,
                    };
                    let mut buf = [0u8; 4];
                    out.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
                }
                0..=0x1f => return None,
                _ => out.push(c),
            }
        }
        String::from_utf8(out).ok()
    }
}

pub fn parse_json(body: &[u8]) -> Option<Json> {
    let mut p = P {
        b: body,
        i: 0,
        depth: 0,
    };
    let v = p.value()?;
    p.ws();
    if p.i == body.len() {
        Some(v)
    } else {
        None
    }
}

/// Escape a string as a JSON string literal (with quotes).
pub fn json_str(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            '\r' => o.push_str("\\r"),
            '\t' => o.push_str("\\t"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

fn count_field(obj: &Json, key: &str) -> Result<u32, ()> {
    match obj.get(key) {
        None | Some(Json::Null) => Ok(0),
        Some(Json::Num(n)) => Ok(if *n <= 0.0 {
            0
        } else {
            (n.floor() as u64).min(MAX_COUNT as u64) as u32
        }),
        Some(_) => Err(()),
    }
}

pub fn parse_agents(body: &[u8]) -> Result<Agents, ()> {
    let v = parse_json(body).ok_or(())?;
    if !matches!(v, Json::Obj(_)) {
        return Err(());
    }
    let source = match v.get("source") {
        Some(Json::Str(s)) => Some(clip(s)),
        _ => None,
    };
    Ok(Agents {
        waiting: count_field(&v, "waiting")?,
        error: count_field(&v, "error")?,
        done: count_field(&v, "done")?,
        idle: count_field(&v, "idle")?,
        source,
    })
}

/// Content of bridge.json.
pub fn discovery_json(port: u16, pid: u32) -> String {
    format!("{{\"app\":\"pixkin\",\"protocol\":{PROTOCOL},\"port\":{port},\"pid\":{pid}}}")
}

// ---------------------------------------------------------------- HTTP

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    /// header names lower-cased
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Response {
    pub status: u16,
    pub body: String,
}

impl Response {
    fn json(status: u16, body: String) -> Self {
        Response { status, body }
    }
    fn err(status: u16, msg: &str) -> Self {
        Response::json(
            status,
            format!("{{\"ok\":false,\"error\":{}}}", json_str(msg)),
        )
    }
    fn ok() -> Self {
        Response::json(200, "{\"ok\":true}".into())
    }
    pub fn to_bytes(&self) -> Vec<u8> {
        let reason = match self.status {
            200 => "OK",
            400 => "Bad Request",
            403 => "Forbidden",
            404 => "Not Found",
            405 => "Method Not Allowed",
            413 => "Payload Too Large",
            _ => "Error",
        };
        let mut h = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
            self.status,
            reason,
            self.body.len()
        );
        if self.status == 405 {
            h.push_str("Allow: GET, POST\r\n");
        }
        h.push_str("\r\n");
        let mut v = h.into_bytes();
        v.extend_from_slice(self.body.as_bytes());
        v
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum ParseError {
    /// need more bytes
    Incomplete,
    TooLarge,
    Bad,
}

/// Parse one HTTP/1.x request from `buf`. `Incomplete` means: read more.
pub fn parse_request(buf: &[u8]) -> Result<Request, ParseError> {
    let end = match buf.windows(4).position(|w| w == b"\r\n\r\n") {
        Some(p) => p,
        None => {
            return if buf.len() >= MAX_REQUEST {
                Err(ParseError::TooLarge)
            } else {
                Err(ParseError::Incomplete)
            }
        }
    };
    let head = std::str::from_utf8(&buf[..end]).map_err(|_| ParseError::Bad)?;
    let mut lines = head.split("\r\n");
    let line = lines.next().ok_or(ParseError::Bad)?;
    let mut parts = line.split(' ');
    let (method, target, version) = match (parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some(m), Some(t), Some(v), None) if !m.is_empty() && t.starts_with('/') => (m, t, v),
        _ => return Err(ParseError::Bad),
    };
    if !version.starts_with("HTTP/1.") {
        return Err(ParseError::Bad);
    }
    let path = target.split(['?', '#']).next().unwrap_or("").to_string();
    let mut headers = Vec::new();
    for l in lines {
        let (k, v) = l.split_once(':').ok_or(ParseError::Bad)?;
        headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
    }
    let len = match headers.iter().find(|(k, _)| k == "content-length") {
        Some((_, v)) => v.parse::<usize>().map_err(|e| match e.kind() {
            std::num::IntErrorKind::PosOverflow => ParseError::TooLarge,
            _ => ParseError::Bad,
        })?,
        None => 0,
    };
    if headers.iter().any(|(k, _)| k == "transfer-encoding") {
        return Err(ParseError::Bad);
    }
    let body_start = end + 4;
    let body_end = body_start.checked_add(len).ok_or(ParseError::TooLarge)?;
    if body_end > MAX_REQUEST {
        return Err(ParseError::TooLarge);
    }
    if buf.len() < body_end {
        return Err(ParseError::Incomplete);
    }
    Ok(Request {
        method: method.to_string(),
        path,
        headers,
        body: buf[body_start..body_end].to_vec(),
    })
}

fn host_is_loopback(host: &str) -> bool {
    let name = host.rsplit_once(':').map(|(h, _)| h).unwrap_or(host);
    matches!(
        name.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "[::1]"
    )
}

impl Bridge {
    pub fn new(version: impl Into<String>, emit: impl Fn(Event) + Send + Sync + 'static) -> Self {
        Bridge {
            state: Mutex::new(PetState {
                pet: "penguin".into(),
                name: "企鹅".into(),
                style: "painted".into(),
                action: "idle".into(),
                seq: 0,
                updated_ms: now_ms(),
            }),
            version: version.into(),
            emit: Box::new(emit),
        }
    }

    /// Called by the frontend (via the `report_pet_state` command). Bumps `seq` only when something changed.
    pub fn report(&self, pet: &str, name: &str, style: &str, action: &str) {
        let (pet, name, style, action) = (clip(pet), clip(name), clip(style), clip(action));
        let mut s = match self.state.lock() {
            Ok(s) => s,
            Err(p) => p.into_inner(),
        };
        if s.pet == pet && s.name == name && s.style == style && s.action == action {
            return;
        }
        s.pet = pet;
        s.name = name;
        s.style = style;
        s.action = action;
        s.seq += 1;
        s.updated_ms = now_ms();
    }

    pub fn snapshot(&self) -> PetState {
        match self.state.lock() {
            Ok(s) => s.clone(),
            Err(p) => p.into_inner().clone(),
        }
    }

    pub fn handle(&self, req: &Request) -> Response {
        if req.header("origin").is_some() {
            return Response::err(403, "browser requests are not allowed");
        }
        if !req
            .header("x-pixkin-client")
            .map(|v| !v.is_empty())
            .unwrap_or(false)
        {
            return Response::err(403, "missing X-Pixkin-Client header");
        }
        if let Some(h) = req.header("host") {
            if !host_is_loopback(h) {
                return Response::err(403, "bad Host");
            }
        }
        let allowed = match req.path.as_str() {
            "/v1/hello" | "/v1/pet" => "GET",
            "/v1/agents" | "/v1/summon" => "POST",
            _ => return Response::err(404, "not found"),
        };
        if req.method != allowed {
            return Response::err(405, "method not allowed");
        }
        match req.path.as_str() {
            "/v1/hello" => Response::json(
                200,
                format!(
                    "{{\"app\":\"pixkin\",\"protocol\":{PROTOCOL},\"version\":{}}}",
                    json_str(&self.version)
                ),
            ),
            "/v1/pet" => {
                let s = self.snapshot();
                Response::json(
                    200,
                    format!(
                        "{{\"pet\":{},\"name\":{},\"style\":{},\"action\":{},\"seq\":{},\"updatedMs\":{}}}",
                        json_str(&s.pet),
                        json_str(&s.name),
                        json_str(&s.style),
                        json_str(&s.action),
                        s.seq,
                        s.updated_ms
                    ),
                )
            }
            "/v1/agents" => match parse_agents(&req.body) {
                Ok(a) => {
                    (self.emit)(Event::Agents(a));
                    Response::ok()
                }
                Err(()) => Response::err(400, "bad JSON body"),
            },
            _ => {
                (self.emit)(Event::Summon);
                Response::ok()
            }
        }
    }
}

// ---------------------------------------------------------------- server

/// Bind 127.0.0.1:47815, falling back to 47816..=47824.
pub fn bind() -> std::io::Result<(TcpListener, u16)> {
    let mut last = None;
    for p in BASE_PORT..BASE_PORT + PORT_TRIES {
        match TcpListener::bind(("127.0.0.1", p)) {
            Ok(l) => return Ok((l, p)),
            Err(e) => last = Some(e),
        }
    }
    Err(last.unwrap_or_else(|| std::io::Error::other("no port")))
}

fn serve_conn(bridge: &Bridge, mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(READ_TIMEOUT));
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 2048];
    let started = std::time::Instant::now();
    let resp = loop {
        match parse_request(&buf) {
            Ok(req) => break bridge.handle(&req),
            Err(ParseError::TooLarge) => break Response::err(413, "request too large"),
            Err(ParseError::Bad) => break Response::err(400, "bad request"),
            Err(ParseError::Incomplete) => {}
        }
        if started.elapsed() > READ_TIMEOUT {
            return;
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    };
    let _ = stream.write_all(&resp.to_bytes());
    let _ = stream.flush();
}

/// Accept loop; blocks forever. Run it in a background thread.
pub fn serve(listener: TcpListener, bridge: Arc<Bridge>) {
    let active = Arc::new(AtomicUsize::new(0));
    for conn in listener.incoming() {
        let Ok(stream) = conn else { continue };
        if active.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
            continue; // drop it
        }
        active.fetch_add(1, Ordering::SeqCst);
        let (b, a) = (bridge.clone(), active.clone());
        let spawned = std::thread::Builder::new()
            .name("pixkin-bridge-conn".into())
            .spawn(move || {
                serve_conn(&b, stream);
                a.fetch_sub(1, Ordering::SeqCst);
            });
        if spawned.is_err() {
            active.fetch_sub(1, Ordering::SeqCst);
        }
    }
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;

    fn bridge() -> (Arc<Bridge>, Arc<Mutex<Vec<Event>>>) {
        let log = Arc::new(Mutex::new(Vec::new()));
        let l = log.clone();
        (
            Arc::new(Bridge::new("9.9.9", move |e| l.lock().unwrap().push(e))),
            log,
        )
    }

    fn req(method: &str, path: &str, extra: &[(&str, &str)], body: &str) -> Request {
        let mut headers = vec![("x-pixkin-client".to_string(), "test".to_string())];
        for (k, v) in extra {
            headers.push((k.to_string(), v.to_string()));
        }
        Request {
            method: method.into(),
            path: path.into(),
            headers,
            body: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn parse_simple_get() {
        let r = parse_request(
            b"GET /v1/hello?x=1 HTTP/1.1\r\nHost: 127.0.0.1:47815\r\nX-Pixkin-Client: a\r\n\r\n",
        )
        .unwrap();
        assert_eq!(r.method, "GET");
        assert_eq!(r.path, "/v1/hello");
        assert_eq!(r.header("x-pixkin-client"), Some("a"));
    }

    #[test]
    fn parse_post_body_and_incomplete() {
        let full = b"POST /v1/agents HTTP/1.1\r\nContent-Length: 11\r\n\r\n{\"done\": 2}";
        assert_eq!(parse_request(&full[..20]), Err(ParseError::Incomplete));
        assert_eq!(
            parse_request(&full[..full.len() - 3]),
            Err(ParseError::Incomplete)
        );
        let r = parse_request(full).unwrap();
        assert_eq!(r.body, b"{\"done\": 2}");
    }

    #[test]
    fn parse_rejects_garbage() {
        assert_eq!(parse_request(b"hello\r\n\r\n"), Err(ParseError::Bad));
        assert_eq!(
            parse_request(b"GET nope HTTP/1.1\r\n\r\n"),
            Err(ParseError::Bad)
        );
        assert_eq!(parse_request(b"GET / SPDY/3\r\n\r\n"), Err(ParseError::Bad));
        assert_eq!(
            parse_request(b"GET / HTTP/1.1\r\nbadheader\r\n\r\n"),
            Err(ParseError::Bad)
        );
        assert_eq!(
            parse_request(b"POST / HTTP/1.1\r\nContent-Length: x\r\n\r\n"),
            Err(ParseError::Bad)
        );
        assert_eq!(
            parse_request(&[0xff, 0xfe, b'\r', b'\n', b'\r', b'\n']),
            Err(ParseError::Bad)
        );
        assert_eq!(
            parse_request(b"POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n"),
            Err(ParseError::Bad)
        );
    }

    #[test]
    fn parse_content_length_overflow() {
        let head = b"POST / HTTP/1.1\r\nContent-Length: 18446744073709551615\r\n\r\n";
        assert_eq!(parse_request(head), Err(ParseError::TooLarge));
    }

    #[test]
    fn parse_request_size_boundary() {
        let head = |len| format!("POST / HTTP/1.1\r\nContent-Length: {len:05}\r\n\r\n");
        let limit = MAX_REQUEST - head(0).len();
        assert_eq!(
            parse_request(head(limit).as_bytes()),
            Err(ParseError::Incomplete)
        );
        assert_eq!(
            parse_request(head(limit + 1).as_bytes()),
            Err(ParseError::TooLarge)
        );
    }

    #[test]
    fn parse_too_large() {
        let big = format!(
            "POST / HTTP/1.1\r\nContent-Length: {}\r\n\r\n",
            MAX_REQUEST + 1
        );
        assert_eq!(parse_request(big.as_bytes()), Err(ParseError::TooLarge));
        assert_eq!(
            parse_request(&vec![b'a'; MAX_REQUEST]),
            Err(ParseError::TooLarge)
        );
    }

    #[test]
    fn json_parser() {
        assert!(parse_json(b"{\"a\":[1,2,{\"b\":null}],\"c\":\"x\\u00e9\\n\"}").is_some());
        assert_eq!(
            parse_json("{\"s\":\"\\ud83d\\ude00 é\"}".as_bytes())
                .unwrap()
                .get("s"),
            Some(&Json::Str("😀 é".into()))
        );
        for bad in [
            "",
            "{",
            "{\"a\":}",
            "{\"a\":1,}",
            "[1,]",
            "{\"a\":1} x",
            "nul",
            "{'a':1}",
            "{\"a\":\"\\x\"}",
            "{\"a\":01x}",
        ] {
            assert!(parse_json(bad.as_bytes()).is_none(), "{bad}");
        }
        assert!(parse_json("[".repeat(100).as_bytes()).is_none());
        assert_eq!(json_str("a\"b\\c\n\u{1}"), "\"a\\\"b\\\\c\\n\\u0001\"");
    }

    #[test]
    fn hello() {
        let (b, _) = bridge();
        let r = b.handle(&req("GET", "/v1/hello", &[], ""));
        assert_eq!(r.status, 200);
        assert_eq!(
            r.body,
            "{\"app\":\"pixkin\",\"protocol\":1,\"version\":\"9.9.9\"}"
        );
    }

    #[test]
    fn agents_ok_clamp_and_missing() {
        let (b, log) = bridge();
        let r = b.handle(&req(
            "POST",
            "/v1/agents",
            &[],
            r#"{"waiting":2,"error":-5,"done":3.9,"extra":{"x":[1]},"source":"analogg"}"#,
        ));
        assert_eq!(r, Response::ok());
        let r = b.handle(&req("POST", "/v1/agents", &[], r#"{"idle":100000}"#));
        assert_eq!(r.status, 200);
        let log = log.lock().unwrap();
        assert_eq!(
            log[0],
            Event::Agents(Agents {
                waiting: 2,
                error: 0,
                done: 3,
                idle: 0,
                source: Some("analogg".into())
            })
        );
        assert_eq!(
            log[1],
            Event::Agents(Agents {
                idle: MAX_COUNT,
                ..Default::default()
            })
        );
    }

    #[test]
    fn agents_bad_json() {
        let (b, log) = bridge();
        for body in ["", "nope", "[1]", "{\"waiting\":\"2\"}", "{\"waiting\":"] {
            assert_eq!(
                b.handle(&req("POST", "/v1/agents", &[], body)).status,
                400,
                "{body}"
            );
        }
        assert!(log.lock().unwrap().is_empty());
    }

    #[test]
    fn summon() {
        let (b, log) = bridge();
        assert_eq!(
            b.handle(&req("POST", "/v1/summon", &[], "")),
            Response::ok()
        );
        assert_eq!(*log.lock().unwrap(), vec![Event::Summon]);
    }

    #[test]
    fn pet_default_and_report() {
        let (b, _) = bridge();
        let r = b.handle(&req("GET", "/v1/pet", &[], ""));
        assert!(
            r.body.contains("\"pet\":\"penguin\"")
                && r.body.contains("\"action\":\"idle\"")
                && r.body.contains("\"seq\":0")
        );
        b.report("bat", "蝙蝠", "painted", "walk");
        b.report("bat", "蝙蝠", "painted", "walk"); // unchanged: no bump
        let s = b.snapshot();
        assert_eq!(
            (s.pet.as_str(), s.action.as_str(), s.seq),
            ("bat", "walk", 1)
        );
        b.report("bat", "蝙蝠", "painted", "call");
        assert_eq!(b.snapshot().seq, 2);
        let r = b.handle(&req("GET", "/v1/pet", &[], ""));
        assert!(
            r.body.contains("\"name\":\"蝙蝠\"")
                && r.body.contains("\"seq\":2")
                && r.body.contains("\"updatedMs\":")
        );
        b.report("a\"b", "x\ny", "s", &"z".repeat(500));
        let s = b.snapshot();
        assert_eq!(s.name, "xy");
        assert_eq!(s.action.len(), MAX_STR);
        assert!(parse_json(b.handle(&req("GET", "/v1/pet", &[], "")).body.as_bytes()).is_some());
    }

    #[test]
    fn auth_and_origin() {
        let (b, log) = bridge();
        let mut r = req("POST", "/v1/summon", &[], "");
        r.headers.clear();
        assert_eq!(b.handle(&r).status, 403);
        let r = req("POST", "/v1/summon", &[("x-pixkin-client", "")], "");
        let mut r2 = r.clone();
        r2.headers = vec![("x-pixkin-client".into(), "".into())];
        assert_eq!(b.handle(&r2).status, 403);
        assert_eq!(
            b.handle(&req(
                "POST",
                "/v1/summon",
                &[("origin", "https://evil.example")],
                ""
            ))
            .status,
            403
        );
        // preflight is not answered
        assert_eq!(
            b.handle(&req(
                "OPTIONS",
                "/v1/summon",
                &[("origin", "https://evil.example")],
                ""
            ))
            .status,
            403
        );
        assert_eq!(
            b.handle(&req("GET", "/v1/hello", &[("origin", "null")], ""))
                .status,
            403
        );
        assert_eq!(
            b.handle(&req("GET", "/v1/hello", &[("host", "evil.example:80")], ""))
                .status,
            403
        );
        assert_eq!(
            b.handle(&req("GET", "/v1/hello", &[("host", "localhost:47815")], ""))
                .status,
            200
        );
        assert_eq!(
            b.handle(&req("GET", "/v1/hello", &[("host", "127.0.0.1")], ""))
                .status,
            200
        );
        assert!(log.lock().unwrap().is_empty());
        // unknown route is also guarded by auth
        let mut r = req("GET", "/nope", &[], "");
        r.headers.clear();
        assert_eq!(b.handle(&r).status, 403);
    }

    #[test]
    fn not_found_and_method() {
        let (b, _) = bridge();
        assert_eq!(b.handle(&req("GET", "/", &[], "")).status, 404);
        assert_eq!(b.handle(&req("GET", "/v1/nope", &[], "")).status, 404);
        assert_eq!(b.handle(&req("GET", "/v1/agents", &[], "")).status, 405);
        assert_eq!(b.handle(&req("POST", "/v1/hello", &[], "")).status, 405);
        assert_eq!(b.handle(&req("DELETE", "/v1/pet", &[], "")).status, 405);
        assert_eq!(b.handle(&req("GET", "/v1/summon", &[], "")).status, 405);
    }

    #[test]
    fn discovery() {
        assert_eq!(
            discovery_json(47815, 12),
            "{\"app\":\"pixkin\",\"protocol\":1,\"port\":47815,\"pid\":12}"
        );
    }

    fn http(port: u16, raw: &[u8]) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s.write_all(raw).unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    #[test]
    fn real_server_loop() {
        let (b, log) = bridge();
        let (listener, port) = bind().unwrap();
        assert!((BASE_PORT..BASE_PORT + PORT_TRIES).contains(&port));
        // a second bind must fall through to another port
        let (_l2, port2) = bind().unwrap();
        assert_ne!(port, port2);
        std::thread::spawn(move || serve(listener, b));

        let out = http(
            port,
            b"GET /v1/hello HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Pixkin-Client: t\r\n\r\n",
        );
        assert!(out.starts_with("HTTP/1.1 200 OK"), "{out}");
        assert!(out.contains("\"version\":\"9.9.9\""));
        assert!(!out.to_ascii_lowercase().contains("access-control"));

        // body split across two writes
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(
            b"POST /v1/agents HTTP/1.1\r\nX-Pixkin-Client: t\r\nContent-Length: 19\r\n\r\n{\"wait",
        )
        .unwrap();
        s.flush().unwrap();
        std::thread::sleep(Duration::from_millis(100));
        s.write_all(b"ing\":3,\"a\":1}").unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        assert!(out.starts_with("HTTP/1.1 200 OK"), "{out}");
        assert_eq!(log.lock().unwrap().len(), 1);

        let out = http(port, b"GET /v1/hello HTTP/1.1\r\n\r\n");
        assert!(out.starts_with("HTTP/1.1 403"), "{out}");
        let out = http(port, b"garbage\r\n\r\n");
        assert!(out.starts_with("HTTP/1.1 400"), "{out}");
        let out = http(
            port,
            b"POST /v1/agents HTTP/1.1\r\nX-Pixkin-Client: t\r\nContent-Length: 999999\r\n\r\n",
        );
        assert!(out.starts_with("HTTP/1.1 413"), "{out}");
        // a client that connects and sends nothing is dropped after the timeout, server stays alive
        let idle = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let out = http(port, b"GET /v1/pet HTTP/1.1\r\nX-Pixkin-Client: t\r\n\r\n");
        assert!(out.starts_with("HTTP/1.1 200 OK"), "{out}");
        drop(idle);
    }
}
