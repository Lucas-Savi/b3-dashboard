import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import CarteiraRecomendada from "./pages/CarteiraRecomendada";
import CorrelacaoSetores from "./pages/CorrelacaoSetores";
import SetoresGovernos from "./pages/SetoresGovernos";
import DividendRanking from "./pages/DividendRanking";
import ExperienciasGraham from "./pages/ExperienciasGraham";
import Home from "./pages/Home";
import InvestidorInteligente from "./pages/InvestidorInteligente";
import MonteCarloRanking from "./pages/MonteCarloRanking";
import RetornoReal from "./pages/RetornoReal";
import Screener from "./pages/Screener";
import Stock from "./pages/Stock";
import SwingTrade from "./pages/SwingTrade";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/acao/:ticker" element={<Stock />} />
        <Route path="/screener" element={<Screener />} />
        <Route path="/dividendos" element={<DividendRanking />} />
        <Route path="/retorno-real" element={<RetornoReal />} />
        <Route path="/investidor-inteligente" element={<InvestidorInteligente />} />
        <Route path="/correlacao" element={<CorrelacaoSetores />} />
        <Route path="/governos" element={<SetoresGovernos />} />
        <Route path="/carteira" element={<CarteiraRecomendada />} />
        <Route path="/monte-carlo" element={<MonteCarloRanking />} />
        <Route path="/swing-trade" element={<SwingTrade />} />
        <Route path="/experiencias" element={<ExperienciasGraham />} />
      </Route>
    </Routes>
  );
}
