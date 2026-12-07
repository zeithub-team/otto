using System.Globalization;

namespace Otto.Shell;

/// <summary>Russian or English for the shell's own texts (the page has its own languages).</summary>
static class Loc
{
    public static bool Ru => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName is "ru" or "uk" or "be" or "kk";
    public static string T(string ru, string en) => Ru ? ru : en;
}
