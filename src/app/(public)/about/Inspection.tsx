import Image from "next/image";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./inspection.module.css";

const checks = [
  {
    title: "Свет и сигналы", x: 15, y: 55,
    text: "Механик просит водителя включить ближний и дальний свет, указатели поворота и аварийную сигнализацию. Затем обходит такси и проверяет, загораются ли стоп-сигналы при нажатии на педаль тормоза.",
    example: "Если один из стоп-сигналов не горит, водитель сзади может слишком поздно заметить торможение.",
  },
  {
    title: "Обзор с места водителя", x: 35, y: 29,
    text: "Механик осматривает ветровое стекло и зеркала. Водитель включает омыватель и стеклоочистители, чтобы показать, как щётки очищают стекло.",
    example: "Даже если щётки движутся, стоит проверить подачу жидкости. Форсунки должны распылять её на стекло.",
  },
  {
    title: "Рулевое управление", x: 67, y: 29,
    text: "Механик проверяет свободный ход руля, крепление деталей и работу усилителя, если он предусмотрен конструкцией. При повороте руля колёса должны поворачиваться плавно, без заеданий.",
    example: "Если руль заметно поворачивается раньше колёс, механик измеряет люфт и сравнивает его с допустимым значением.",
  },
  {
    title: "Шины и колёса", x: 90, y: 87,
    text: "На каждом колесе механик проверяет крепёж, состояние диска и шины. Он осматривает боковины, ищет расслоения и измеряет остаточную глубину рисунка протектора.",
    example: "Если через порез видны нити корда, шину нужно заменить, даже когда глубина протектора в норме.",
  },
  {
    title: "Тормозная система", x: 11, y: 84,
    text: "Механик проверяет герметичность тормозного привода и действие рабочей и стояночной тормозных систем. Следы жидкости возле колеса требуют отдельной проверки.",
    example: "Если из тормозного шланга вытекает жидкость, выпускать такси на линию нельзя.",
  },
  {
    title: "Шашка на крыше", x: 50, y: 19,
    text: "Оранжевый опознавательный фонарь должен стоять точно в центре крыши. Проверьте его положение и по длине, и по ширине автомобиля.",
    example: "Спереди и сзади на фонаре должны быть чёрные квадраты 23 × 23 мм в шахматном порядке. В верхнем ряду четыре квадрата, в нижнем пять.",
  },
  {
    title: "Оклейка такси", x: 86, y: 35,
    text: "Если кузов не жёлтый, вдоль обоих бортов нужна жёлтая полоса по всей длине. На дверях её ширина должна быть не менее 200 мм. На обеих передних дверях проверьте шашечки. Если есть полоса, шашечки размещают на ней.",
    example: "На каждой передней двери должны быть краткое наименование перевозчика или фамилия и инициалы ИП, а также УНП. Высота букв и цифр — не менее 15 мм.",
    sideView: true,
  },
];

export default function Inspection() {
  const [active, setActive] = useState(0);
  const sideView = checks[active].sideView;
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rows = Array.from(list.current!.children);
    function update() {
      const target = window.innerHeight * (window.innerWidth <= 800 ? 0.68 : 0.5);
      const next = rows.findIndex(row => row.getBoundingClientRect().bottom > target);
      setActive(next === -1 ? rows.length - 1 : next);
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  function showCheck(i: number) {
    const row = list.current!.children[i];
    const { top, height } = row.getBoundingClientRect();
    window.scrollBy({
      top: top + height / 2 - window.innerHeight * (window.innerWidth <= 800 ? 0.68 : 0.5),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section className={styles.guide} aria-labelledby="inspection-title">
      <a className={styles.jump} href="#inspection"><ArrowDown size={17} /> Как проходит осмотр</a>
      <header className={styles.intro}>
        <h2 id="inspection-title">Такси перед выездом</h2>
        <p>Перед выездом на линию перевозчик организует контроль технического состояния автомобиля. Покажем, что проверяет механик и как убедиться, что такси оформлено по правилам Беларуси.</p>
      </header>
      <div id="inspection" className={styles.tour}>
        <div className={styles.stage}>
          <div className={styles.vehicle} data-side={sideView}>
            <div className={styles.view} aria-hidden={!!sideView}>
              <Image src="/images/mers-front.webp" width={800} height={600} unoptimized alt="Такси Mercedes-Benz с точками осмотра" />
              <span className={styles.beams} data-on={active === 0} />
              {active === 1 && <svg className={styles.wipers} viewBox="0 0 480 360" aria-hidden="true">
                <path d="M215 118L107 115"/><path d="M355 118L247 115"/>
              </svg>}
            </div>
            <div className={styles.view} aria-hidden={!sideView}>
              <Image src="/images/mers-side.webp" width={800} height={600} unoptimized
                alt="Mercedes-Benz сбоку с жёлтой полосой, шашечками и данными перевозчика на передней двери" />
            </div>
            {checks.map((check, i) => (
              <button key={check.title} type="button" aria-label={check.title} title={check.title} aria-current={active === i ? "step" : undefined}
                className={styles.point} style={{ left: `${sideView ? (i + 0.5) * 100 / checks.length : check.x}%`, top: sideView ? "86%" : `${check.y}%` }} onClick={() => showCheck(i)}>
                {i + 1}
              </button>
            ))}
          </div>
          <div className={styles.progress}>0{active + 1}<span><i style={{ transform: `scaleX(${(active + 1) / checks.length})` }} /></span>0{checks.length}</div>
        </div>
        <div ref={list} className={styles.steps}>
          {checks.map((check, i) => (
            <section key={check.title} data-active={active === i}>
              <small>Проверка 0{i + 1}</small>
              <h3>{check.title}</h3>
              <p>{check.text}</p>
              {check.sideView && <p>На каждой передней двери — два ряда чёрных квадратов 45 × 45 мм в шахматном порядке. Сверху шесть, снизу семь.</p>}
              <p className={styles.example}>{check.example}</p>
            </section>
          ))}
        </div>
      </div>
      <footer className={styles.end}>
        <h2>Когда выезд запрещён?</h2>
        <p>Если обнаружена неисправность из приложения 4 к ПДД Беларуси, такси нельзя выпускать на линию. После ремонта механик повторно проверяет автомобиль.</p>
        <p>Перед работой в такси устраните и нарушения в оформлении. Требования к фонарю и оформлению кузова приведены в пунктах 14 и 16 и приложениях 1–3 к Правилам автомобильных перевозок пассажиров.</p>
        <nav aria-label="Нормативные документы Республики Беларусь">
          <a href="https://etalononline.by/document/?regnum=c22600147" target="_blank" rel="noreferrer">Правила перевозок пассажиров <ArrowUpRight size={16}/></a>
          <a href="https://pdd.by/pdd/ru/p26/" target="_blank" rel="noreferrer">ПДД, п. 194 <ArrowUpRight size={16}/></a>
          <a href="https://pdd.by/pdd/ru/a4/" target="_blank" rel="noreferrer">Приложение 4 <ArrowUpRight size={16}/></a>
        </nav>
      </footer>
    </section>
  );
}
