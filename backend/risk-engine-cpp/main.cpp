// XCROW risk & fee engine
// A dependency-free C++17 HTTP microservice. It scores escrow risk and
// returns a platform fee in basis points for a given trade.
//
//   GET  /health          -> liveness
//   POST /quote           -> { feeBps, riskScore, riskBand, flags, engine }
//
// Build:  g++ -std=c++17 -O2 -o xcrow-risk.exe main.cpp -lws2_32   (Windows)
//         g++ -std=c++17 -O2 -o xcrow-risk main.cpp                (POSIX)

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
using socket_t = SOCKET;
static const socket_t INVALID_SOCK = INVALID_SOCKET;
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
using socket_t = int;
static const socket_t INVALID_SOCK = -1;
#endif

// ----------------------------- JSON (flat) -----------------------------

struct JsonValue {
    enum class Type { Null, Bool, Number, String } type = Type::Null;
    bool boolean = false;
    double number = 0;
    std::string text;
};

using JsonObject = std::map<std::string, JsonValue>;

class JsonParser {
public:
    explicit JsonParser(const std::string &src) : s_(src) {}

    JsonObject parseObject() {
        JsonObject out;
        skipWs();
        expect('{');
        skipWs();
        if (peek() == '}') {
            ++i_;
            return out;
        }
        while (i_ < s_.size()) {
            skipWs();
            std::string key = parseString();
            skipWs();
            expect(':');
            skipWs();
            out[key] = parseValue();
            skipWs();
            char c = peek();
            if (c == ',') {
                ++i_;
                continue;
            }
            expect('}');
            break;
        }
        return out;
    }

private:
    const std::string &s_;
    size_t i_ = 0;

    char peek() const { return i_ < s_.size() ? s_[i_] : '\0'; }
    void skipWs() {
        while (i_ < s_.size() && std::isspace(static_cast<unsigned char>(s_[i_]))) ++i_;
    }
    void expect(char c) {
        if (peek() != c) throw std::runtime_error("malformed JSON");
        ++i_;
    }
    std::string parseString() {
        expect('"');
        std::string out;
        while (i_ < s_.size()) {
            char c = s_[i_++];
            if (c == '"') return out;
            if (c == '\\' && i_ < s_.size()) {
                char e = s_[i_++];
                switch (e) {
                    case 'n': out += '\n'; break;
                    case 't': out += '\t'; break;
                    case 'r': out += '\r'; break;
                    case 'b': out += '\b'; break;
                    case 'f': out += '\f'; break;
                    case 'u': {
                        // Keep it simple: skip the 4 hex digits, emit '?'.
                        if (i_ + 4 <= s_.size()) i_ += 4;
                        out += '?';
                        break;
                    }
                    default: out += e;
                }
            } else {
                out += c;
            }
        }
        throw std::runtime_error("unterminated string");
    }
    JsonValue parseValue() {
        JsonValue v;
        char c = peek();
        if (c == '"') {
            v.type = JsonValue::Type::String;
            v.text = parseString();
        } else if (c == 't' || c == 'f') {
            v.type = JsonValue::Type::Bool;
            if (s_.compare(i_, 4, "true") == 0) { v.boolean = true; i_ += 4; }
            else if (s_.compare(i_, 5, "false") == 0) { v.boolean = false; i_ += 5; }
            else throw std::runtime_error("bad literal");
        } else if (c == 'n') {
            if (s_.compare(i_, 4, "null") != 0) throw std::runtime_error("bad literal");
            i_ += 4;
        } else if (c == '[') {
            // Arrays are not needed in requests; skip them safely.
            int depth = 0;
            do {
                char d = s_[i_++];
                if (d == '[') ++depth;
                if (d == ']') --depth;
                if (i_ >= s_.size()) break;
            } while (depth > 0);
        } else {
            v.type = JsonValue::Type::Number;
            size_t start = i_;
            while (i_ < s_.size() && (std::isdigit(static_cast<unsigned char>(s_[i_])) || s_[i_] == '-' ||
                                      s_[i_] == '+' || s_[i_] == '.' || s_[i_] == 'e' || s_[i_] == 'E')) {
                ++i_;
            }
            v.number = std::strtod(s_.substr(start, i_ - start).c_str(), nullptr);
        }
        return v;
    }
};

static std::string jsonEscape(const std::string &in) {
    std::string out;
    for (char c : in) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) out += ' ';
                else out += c;
        }
    }
    return out;
}

// ----------------------------- risk model -----------------------------

struct QuoteInput {
    std::string amount;
    std::string currency;
    std::string kind;
    double usdValue = 0;
    int userAgeDays = 0;
    int priorEscrows = 0;
    int deadlineHours = 0;
    bool counterpartyRegistered = false;
};

struct Quote {
    int feeBps = 120;
    int riskScore = 0;
    std::string riskBand;
    std::vector<std::string> flags;
};

static std::string getStr(const JsonObject &o, const std::string &k, const std::string &def = "") {
    auto it = o.find(k);
    if (it == o.end() || it->second.type != JsonValue::Type::String) return def;
    return it->second.text;
}

static double getNum(const JsonObject &o, const std::string &k, double def = 0) {
    auto it = o.find(k);
    if (it == o.end() || it->second.type != JsonValue::Type::Number) return def;
    return it->second.number;
}

static bool getBool(const JsonObject &o, const std::string &k, bool def = false) {
    auto it = o.find(k);
    if (it == o.end() || it->second.type != JsonValue::Type::Bool) return def;
    return it->second.boolean;
}

static bool isRoundAmount(const std::string &amount) {
    auto dot = amount.find('.');
    if (dot == std::string::npos) return true;
    for (size_t i = dot + 1; i < amount.size(); ++i) {
        if (amount[i] != '0') return false;
    }
    return true;
}

static Quote computeQuote(const QuoteInput &in) {
    Quote q;
    int score = 20;

    if (in.userAgeDays < 7) { score += 18; q.flags.push_back("new-account"); }
    if (in.priorEscrows == 0) { score += 10; q.flags.push_back("first-escrow"); }
    if (!in.counterpartyRegistered) { score += 8; q.flags.push_back("unregistered-counterparty"); }
    if (in.usdValue > 10000) { score += 15; q.flags.push_back("high-value"); }
    if (in.usdValue > 100000) { score += 10; q.flags.push_back("very-high-value"); }
    if (in.kind == "crypto") { score += 4; q.flags.push_back("crypto-settlement"); }
    if (in.kind == "stablecoin") { score += 1; q.flags.push_back("stablecoin-settlement"); }
    if (in.deadlineHours > 0 && in.deadlineHours < 24) { score += 6; q.flags.push_back("short-deadline"); }
    if (isRoundAmount(in.amount)) { score += 3; q.flags.push_back("round-amount"); }
    if (in.usdValue < 5) { score += 5; q.flags.push_back("dust-amount"); }

    q.riskScore = std::min(score, 100);
    int fee = 120;
    if (q.riskScore >= 40) fee += 30;
    if (q.riskScore >= 70) fee += 20;
    if (in.usdValue > 50000) fee += 10;
    q.feeBps = std::min(fee, 300);
    q.riskBand = q.riskScore < 25 ? "low" : q.riskScore < 50 ? "moderate" : q.riskScore < 75 ? "elevated" : "high";
    return q;
}

static std::string quoteJson(const Quote &q) {
    std::ostringstream os;
    os << "{\"feeBps\":" << q.feeBps
       << ",\"riskScore\":" << q.riskScore
       << ",\"riskBand\":\"" << jsonEscape(q.riskBand) << "\""
       << ",\"flags\":[";
    for (size_t i = 0; i < q.flags.size(); ++i) {
        if (i) os << ",";
        os << "\"" << jsonEscape(q.flags[i]) << "\"";
    }
    os << "],\"engine\":\"xcrow-risk-cpp\",\"version\":\"1.0.0\"}";
    return os.str();
}

// ----------------------------- HTTP -----------------------------

static void closeSocket(socket_t s) {
#ifdef _WIN32
    closesocket(s);
#else
    ::close(s);
#endif
}

static void respond(socket_t client, int status, const std::string &body) {
    const char *reason = status == 200 ? "OK" : status == 201 ? "Created" : status == 204 ? "No Content"
                         : status == 400 ? "Bad Request" : status == 401 ? "Unauthorized"
                         : status == 404 ? "Not Found" : "Internal Server Error";
    std::ostringstream os;
    os << "HTTP/1.1 " << status << " " << reason << "\r\n"
       << "Content-Type: application/json\r\n"
       << "Content-Length: " << body.size() << "\r\n"
       << "Connection: close\r\n"
       << "Access-Control-Allow-Origin: *\r\n"
       << "\r\n"
       << body;
    const std::string out = os.str();
    size_t sent = 0;
    while (sent < out.size()) {
        int n = send(client, out.c_str() + sent, static_cast<int>(out.size() - sent), 0);
        if (n <= 0) break;
        sent += static_cast<size_t>(n);
    }
}

struct HttpRequest {
    std::string method;
    std::string path;
    std::map<std::string, std::string> headers;
    std::string body;
};

static HttpRequest readRequest(socket_t client) {
    HttpRequest req;
    std::string data;
    char buf[4096];
    size_t headerEnd = std::string::npos;
    while ((headerEnd = data.find("\r\n\r\n")) == std::string::npos) {
        int n = recv(client, buf, sizeof(buf), 0);
        if (n <= 0) return req;
        data.append(buf, static_cast<size_t>(n));
        if (data.size() > (1u << 20)) return req;
    }
    size_t lineEnd = data.find("\r\n");
    std::istringstream first(data.substr(0, lineEnd));
    first >> req.method >> req.path;
    auto qm = req.path.find('?');
    if (qm != std::string::npos) req.path = req.path.substr(0, qm);

    size_t pos = lineEnd + 2;
    size_t contentLength = 0;
    while (pos < headerEnd) {
        size_t eol = data.find("\r\n", pos);
        if (eol == std::string::npos) break;
        std::string line = data.substr(pos, eol - pos);
        auto colon = line.find(':');
        if (colon != std::string::npos) {
            std::string key = line.substr(0, colon);
            std::string val = line.substr(colon + 1);
            while (!val.empty() && (val.front() == ' ' || val.front() == '\t')) val.erase(val.begin());
            std::transform(key.begin(), key.end(), key.begin(), [](unsigned char c) { return std::tolower(c); });
            req.headers[key] = val;
            if (key == "content-length") contentLength = std::strtoul(val.c_str(), nullptr, 10);
        }
        pos = eol + 2;
    }
    req.body = data.substr(headerEnd + 4);
    while (req.body.size() < contentLength) {
        int n = recv(client, buf, sizeof(buf), 0);
        if (n <= 0) break;
        req.body.append(buf, static_cast<size_t>(n));
    }
    if (req.body.size() > contentLength) req.body.resize(contentLength);
    return req;
}

static void handleClient(socket_t client, const std::string &serviceKey) {
    HttpRequest req = readRequest(client);
    if (req.method.empty()) {
        closeSocket(client);
        return;
    }
    if (req.method == "OPTIONS") {
        respond(client, 204, "");
    } else if (req.method == "GET" && req.path == "/health") {
        respond(client, 200, "{\"service\":\"xcrow-risk\",\"status\":\"ok\",\"engine\":\"c++\",\"version\":\"1.0.0\"}");
    } else if (req.method == "POST" && req.path == "/quote") {
        auto it = req.headers.find("x-internal-key");
        if (it == req.headers.end() || it->second != serviceKey) {
            respond(client, 401, "{\"error\":\"invalid service key\"}");
        } else {
            try {
                JsonParser parser(req.body);
                JsonObject obj = parser.parseObject();
                QuoteInput in;
                in.amount = getStr(obj, "amount");
                in.currency = getStr(obj, "currency", "USD");
                in.kind = getStr(obj, "kind", "fiat");
                in.usdValue = getNum(obj, "usdValue");
                in.userAgeDays = static_cast<int>(getNum(obj, "userAgeDays"));
                in.priorEscrows = static_cast<int>(getNum(obj, "priorEscrows"));
                in.deadlineHours = static_cast<int>(getNum(obj, "deadlineHours"));
                in.counterpartyRegistered = getBool(obj, "counterpartyRegistered");
                if (in.amount.empty()) {
                    respond(client, 400, "{\"error\":\"amount is required\"}");
                } else {
                    respond(client, 200, quoteJson(computeQuote(in)));
                }
            } catch (const std::exception &e) {
                respond(client, 400, std::string("{\"error\":\"") + jsonEscape(e.what()) + "\"}");
            }
        }
    } else if (req.method == "GET" && req.path == "/") {
        respond(client, 200, "{\"service\":\"xcrow-risk\",\"endpoints\":[\"/health\",\"/quote\"]}");
    } else {
        respond(client, 404, "{\"error\":\"not found\"}");
    }
    closeSocket(client);
}

int main() {
    const char *portEnv = std::getenv("XCROW_RISK_PORT");
    int port = portEnv ? std::atoi(portEnv) : 8084;
    const char *keyEnv = std::getenv("XCROW_INTERNAL_KEY");
    std::string serviceKey = keyEnv ? keyEnv : "xcrow-dev-internal-key";

#ifdef _WIN32
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        std::fprintf(stderr, "WSAStartup failed\n");
        return 1;
    }
#endif
    socket_t server = socket(AF_INET, SOCK_STREAM, 0);
    if (server == INVALID_SOCK) {
        std::fprintf(stderr, "socket() failed\n");
        return 1;
    }
    int opt = 1;
    setsockopt(server, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char *>(&opt), sizeof(opt));
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(static_cast<unsigned short>(port));
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (bind(server, reinterpret_cast<sockaddr *>(&addr), sizeof(addr)) != 0) {
        std::fprintf(stderr, "bind() failed on port %d\n", port);
        return 1;
    }
    listen(server, 64);
    std::printf("XCROW risk engine (C++) listening on http://127.0.0.1:%d\n", port);
    std::fflush(stdout);
    for (;;) {
        socket_t client = accept(server, nullptr, nullptr);
        if (client == INVALID_SOCK) continue;
        std::thread t(handleClient, client, serviceKey);
        t.detach();
    }
}
