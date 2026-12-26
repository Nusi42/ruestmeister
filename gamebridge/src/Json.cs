using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Tiny JSON string escaper. The bridge hand-writes small JSON payloads, so a
    /// full serializer would be overkill; this covers correct string quoting.
    /// </summary>
    internal static class Json
    {
        /// <summary>
        /// Formats a double as a JSON number. Invariant culture is essential —
        /// the game runs under the user's locale, where "," would corrupt JSON.
        /// </summary>
        public static string Number(double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value)) return "null";
            if (value == System.Math.Floor(value) && System.Math.Abs(value) < 1e15)
                return ((long)value).ToString(System.Globalization.CultureInfo.InvariantCulture);
            return value.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// The bridge's refusal body, <c>{"error":"…"}</c>, with the message
        /// escaped — a route never splices a raw value into it.
        /// </summary>
        public static string Error(string message)
        {
            return "{\"error\":" + String(message) + "}";
        }

        public static string String(string value)
        {
            if (value == null) return "null";
            var sb = new StringBuilder(value.Length + 2);
            sb.Append('"');
            foreach (char c in value)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }
    }
}
