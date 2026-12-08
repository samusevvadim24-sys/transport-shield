"use client";

import { useState } from "react";
import { AuthService, getDashboardPath } from "@/services/auth.service";

export default function LoginPage() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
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

            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Пароль"
              aria-label="Пароль"
              disabled={isLoading}
            />

            {errorMessage && (
              <div className="login-error" role="alert">
                {errorMessage}
              </div>
            )}

            <button type="submit" className="login-submit" disabled={isLoading}>
              {isLoading ? "Входим…" : "Войти"}
            </button>

            <div className="login-secondary">
              <span>Регистрация</span>
              <span>Забыли пароль?</span>
            </div>
          </form>
        </section>
      </section>
    </main>
  );
}
