"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AuthService, getDashboardPath } from "@/services/auth.service";

export default function LoginPage() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [leftHeadlight, setLeftHeadlight] = useState(false);
  const [rightHeadlight, setRightHeadlight] = useState(false);
  const [hazards, setHazards] = useState(false);
  const [checkersLit, setCheckersLit] = useState(false);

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

      window.location.assign(dashboardPath);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка при входе. Попробуйте позже.",
      );
      setIsLoading(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-frame" aria-label="Вход в систему АТЭУХ">
        <nav className="login-nav" aria-label="Главная навигация">
          <span>Главная</span>
          <span>О нас</span>
          <span>Контакты</span>
        </nav>

        <div className="login-brand">АТЭУХ</div>

        <section className="login-panel" aria-label="Форма входа">
          <form onSubmit={handleLogin} className="login-form">
            <input
              id="login"
              name="login"
              type="text"
              autoComplete="username"
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              placeholder="Введите логин"
              aria-label="Логин"
              disabled={isLoading}
            />

            <div className="login-password-field">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Пароль"
                aria-label="Пароль"
                disabled={isLoading}
              />
              <button
                type="button"
                className="login-password-toggle"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                aria-pressed={showPassword}
                disabled={isLoading}
              >
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>

            {errorMessage && (
              <div className="login-error" role="alert">
                {errorMessage}
              </div>
            )}

            <button type="submit" className="login-submit" disabled={isLoading}>
              {isLoading ? "Входим…" : "Войти"}
            </button>

          </form>
        </section>
        <section className="taxi-scene" aria-label="Интерактивный автомобиль такси Mercedes-Benz E-Class W213">
          <div className={`taxi-photo-wrap ${hazards ? "is-hazards" : ""} ${checkersLit ? "is-checkers-lit" : ""}`}>
            <img
              className="taxi-photo"
              src="https://upload.wikimedia.org/wikipedia/commons/f/f2/Mercedes_W213_Elegance_White_1.jpg"
              alt="Белый Mercedes-Benz E-Class W213, вид спереди"
              loading="eager"
            />
            <div className="taxi-roof-sign" aria-hidden="true">TAXI</div>
            <div className="taxi-hood-stripe" aria-hidden="true">
              <span className="taxi-checker-pattern" />
            </div>
            <button type="button" className={`taxi-hotspot taxi-headlight taxi-headlight-left ${leftHeadlight ? "is-on" : ""}`} onClick={() => setLeftHeadlight((value) => !value)} aria-label={leftHeadlight ? "Выключить левую фару" : "Включить левую фару"} aria-pressed={leftHeadlight} />
            <button type="button" className={`taxi-hotspot taxi-headlight taxi-headlight-right ${rightHeadlight ? "is-on" : ""}`} onClick={() => setRightHeadlight((value) => !value)} aria-label={rightHeadlight ? "Выключить правую фару" : "Включить правую фару"} aria-pressed={rightHeadlight} />
            <button type="button" className="taxi-hotspot taxi-hazard-control" onClick={() => setHazards((value) => !value)} aria-label={hazards ? "Выключить аварийную сигнализацию" : "Включить аварийную сигнализацию"} aria-pressed={hazards} />
            <button type="button" className="taxi-hotspot taxi-checker-control" onClick={() => setCheckersLit((value) => !value)} aria-label={checkersLit ? "Выключить подсветку шашечек" : "Включить подсветку шашечек"} aria-pressed={checkersLit} />
          </div>
          <div className="taxi-controls-hint" aria-live="polite">Нажми на фары, центр решётки (аварийка) или шашечки</div>
          <a className="taxi-photo-credit" href="https://commons.wikimedia.org/wiki/File:Mercedes_W213_Elegance_White_1.jpg" target="_blank" rel="noreferrer">Фото: Damian B Oh · CC BY-SA 4.0</a>
        </section>
      </section>
    </main>
  );
}
