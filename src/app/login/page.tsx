"use client";

import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { useState } from "react";
import { AuthService, getDashboardPath } from "@/services/auth.service";

export default function LoginPage() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!login.trim() || !password) {
      setErrorMessage("Введите логин и пароль");
      return;
    }

    setIsLoading(true);
    setErrorMessage("");

    try {
      const session = await AuthService.login(login, password);
      const dashboardPath = getDashboardPath(session.role);

      if (!dashboardPath) {
        throw new Error("Для пользователя не настроена роль");
      }

      // Даём такси завершить анимацию отъезда после успешной авторизации.
      setIsLeaving(true);
      await new Promise((resolve) => window.setTimeout(resolve, 760));
      window.location.assign(dashboardPath);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка при входе. Попробуйте позже.",
      );
      setIsLoading(false);
      setIsLeaving(false);
    }
  };

  return (
    <main className={`login-scene${isLeaving ? " is-leaving" : ""}`}>
      <div className="login-ambient login-ambient-one" aria-hidden="true" />
      <div className="login-ambient login-ambient-two" aria-hidden="true" />
      <div className="login-road" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>

      <div className="taxi-arrival" aria-hidden="true">
        <TaxiCar />
      </div>

      <div className="login-shell">
        <section className="login-card" aria-labelledby="login-title">
          <div className="login-brand">
            <span className="login-brand-mark">
              <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path d="M16 3.5 27 8v7.2c0 6.4-4.4 11.1-11 13.3C10.4 26.3 6 21.6 6 15.2V8l10-4.5Z" stroke="currentColor" strokeWidth="1.7" />
                <path d="m11.5 16 3 3 6.5-7" stroke="#F5C842" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span>TRANSPORT SHIELD</span>
          </div>

          <div className="login-heading">
            <p className="login-eyebrow">ЛИЧНЫЙ КАБИНЕТ</p>
            <h1 id="login-title">С возвращением</h1>
            <p>Войдите, чтобы продолжить работу</p>
          </div>

          {errorMessage && (
            <div className="login-error" role="alert">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleLogin} className="login-form">
            <div className="login-field">
              <label htmlFor="login">Логин</label>
              <div className="login-input-wrap">
                <UserRound size={18} strokeWidth={1.8} aria-hidden="true" />
                <input
                  id="login"
                  name="login"
                  type="text"
                  autoComplete="username"
                  value={login}
                  onChange={(event) => setLogin(event.target.value)}
                  placeholder="Введите логин"
                  disabled={isLoading}
                />
              </div>
            </div>

            <div className="login-field">
              <label htmlFor="password">Пароль</label>
              <div className="login-input-wrap">
                <LockKeyhole size={18} strokeWidth={1.8} aria-hidden="true" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Введите пароль"
                  disabled={isLoading}
                />
                <button
                  type="button"
                  className="login-password-toggle"
                  aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                  onClick={() => setShowPassword((value) => !value)}
                  disabled={isLoading}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button type="submit" className="login-submit" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="login-spinner" aria-hidden="true" />
                  Выполняется вход…
                </>
              ) : (
                <>
                  Войти
                  <ArrowRight size={18} strokeWidth={2} />
                </>
              )}
            </button>
          </form>

          <div className="login-card-foot">
            <span className="login-status-dot" />
            Защищённое соединение
          </div>
        </section>
      </div>
    </main>
  );
}

function TaxiCar() {
  return (
    <svg
      className="taxi-car-svg"
      viewBox="0 0 760 270"
      role="img"
      aria-label="Белое такси с жёлтой полосой и шашечками"
    >
      <defs>
        <linearGradient id="taxi-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".48" stopColor="#E9EDF1" />
          <stop offset="1" stopColor="#AEB8C2" />
        </linearGradient>
        <linearGradient id="taxi-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#26394D" />
          <stop offset=".55" stopColor="#101D2D" />
          <stop offset="1" stopColor="#344B60" />
        </linearGradient>
        <linearGradient id="taxi-yellow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE477" />
          <stop offset="1" stopColor="#E7AD18" />
        </linearGradient>
        <linearGradient id="taxi-headlight" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#FFF9D7" />
          <stop offset="1" stopColor="#F5C842" stopOpacity="0" />
        </linearGradient>
        <filter id="taxi-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="7" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <pattern id="taxi-checkers" width="18" height="18" patternUnits="userSpaceOnUse">
          <rect width="18" height="18" fill="#F5C842" />
          <rect width="9" height="9" fill="#17202A" />
          <rect x="9" y="9" width="9" height="9" fill="#17202A" />
        </pattern>
      </defs>

      <ellipse cx="382" cy="228" rx="300" ry="17" fill="#020914" opacity=".58" />

      <g className="taxi-car-body">
        {/* Мягкий свет передней фары */}
        <path d="M648 143 754 116 754 187 649 166Z" fill="url(#taxi-headlight)" opacity=".42" />

        {/* Основной силуэт кузова */}
        <path
          d="M77 174 91 145Q98 132 121 126L190 111 258 55Q276 39 310 37L475 37Q508 38 532 61L594 119 650 132Q676 138 687 157L696 181 685 204 91 204 70 192Z"
          fill="url(#taxi-body)"
          stroke="#F8FAFC"
          strokeWidth="3"
          strokeLinejoin="round"
        />

        {/* Стёкла */}
        <path d="m207 108 59-49q12-10 34-10h68v59Z" fill="url(#taxi-glass)" stroke="#526477" strokeWidth="2" />
        <path d="M380 49h91q25 1 43 20l42 39H380Z" fill="url(#taxi-glass)" stroke="#526477" strokeWidth="2" />
        <path d="m278 59-55 47h70V59Z" fill="#AFC0CE" opacity=".12" />
        <path d="M395 55h68q20 1 34 15l26 24H395Z" fill="#AFC0CE" opacity=".1" />
        <path d="M377 48v62" stroke="#8D9AA7" strokeWidth="3" opacity=".75" />
        <path d="m550 112 22 3" stroke="#6D7C8B" strokeWidth="2" />

        {/* Жёлтая полоса такси */}
        <path d="M91 145 190 126 606 126 665 145 678 170 92 170Z" fill="url(#taxi-yellow)" />
        <path d="M95 147 190 130h414l58 17" fill="none" stroke="#FFF1A8" strokeWidth="2" opacity=".7" />

        {/* Шашечка на дверях */}
        <rect x="294" y="130" width="112" height="36" rx="2" fill="url(#taxi-checkers)" />
        <rect x="294" y="130" width="112" height="36" rx="2" fill="none" stroke="#D49C18" strokeWidth="1" />

        {/* Двери и ручки */}
        <path d="M281 112 269 198M421 111l-5 87M550 113l22 86" stroke="#7D8994" strokeWidth="1.5" opacity=".75" />
        <path d="M310 119h29M448 119h29" stroke="#6F7D89" strokeWidth="3" strokeLinecap="round" />
        <path d="M95 184h575" stroke="#87939D" strokeWidth="2" opacity=".55" />

        {/* Бамперы, фары и фонари */}
        <path d="m75 168 20-7 12 13-7 9-25-3Z" fill="#F5F7F9" stroke="#A8B3BD" strokeWidth="1.5" />
        <path d="m665 151 19 7 6 14-20-2Z" fill="#FF5D62" filter="url(#taxi-glow)" />
        <path d="m667 151 15 6 5 9-15-2Z" fill="#FF7074" />
        <path d="m83 155 26-7 8 7-20 8Z" fill="#FFF8D6" filter="url(#taxi-glow)" />
        <path d="m85 155 22-6 5 4-18 6Z" fill="#FFFCEB" />

        {/* Зеркало и крыша */}
        <path d="m203 110-12-13q-4-4-10-2l-8 5 11 12Z" fill="#DCE2E7" stroke="#9DA9B3" strokeWidth="1.5" />
        <rect x="346" y="20" width="82" height="18" rx="5" fill="#17202A" />
        <rect x="352" y="14" width="70" height="14" rx="4" fill="#F5C842" filter="url(#taxi-glow)" />
        <rect x="356" y="16" width="62" height="10" rx="2" fill="url(#taxi-checkers)" />
        <path d="M350 30h74" stroke="#FFF2AE" strokeWidth="1.5" opacity=".9" />

        {/* Колёса */}
        <g transform="translate(207 194)"><g className="taxi-wheel">
          <circle r="39" fill="#111923" stroke="#64717E" strokeWidth="4" />
          <circle r="29" fill="#263442" stroke="#AEB8C2" strokeWidth="3" />
          <circle r="21" fill="#AEB8C2" />
          <g stroke="#3B4B5B" strokeWidth="5" strokeLinecap="round">
            <path d="M0-19V-6M0 6V19M-19 0H-6M6 0H19M-13-13l9 9M4 4l9 9M13-13 4-4M-4 4l-9 9" />
          </g>
          <circle r="6" fill="#E5EAF0" />
          </g>
        </g>
        <g transform="translate(565 194)"><g className="taxi-wheel">
          <circle r="39" fill="#111923" stroke="#64717E" strokeWidth="4" />
          <circle r="29" fill="#263442" stroke="#AEB8C2" strokeWidth="3" />
          <circle r="21" fill="#AEB8C2" />
          <g stroke="#3B4B5B" strokeWidth="5" strokeLinecap="round">
            <path d="M0-19V-6M0 6V19M-19 0H-6M6 0H19M-13-13l9 9M4 4l9 9M13-13 4-4M-4 4l-9 9" />
          </g>
          <circle r="6" fill="#E5EAF0" />
          </g>
        </g>
      </g>
    </svg>
  );
}
