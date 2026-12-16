# 전문가 라벨 수집 기록 (2026-12-16)

공개 자료에서 날짜가 있는 엘리엇 카운트를 찾아 기록한다. 원문은 옮기지 않고 날짜·라벨·가격 같은 사실만 우리 말로 적고 출처를 단다. 차트 이미지는 옮기지 않는다.

## 채점에 넣은 라벨 (기준: 이름 있는 분석가나 회사, 게시일, 본문에 날짜가 있는 꼭짓점 3개 이상)

| 파일 | 저자 | 게시 | 시장 | 카운트 | 등급 |
|---|---|---|---|---|---|
| djia-frost-prechter.json, -cycle4 | Frost & Prechter | 책 | 다우 | 사이클·프라이머리 상승 1932~1974 | 기존 |
| sp500-frost-prechter.json, -cycle4 | Frost & Prechter | 책 | S&P 500 | 같은 카운트 | 기존 |
| wti-ewf-2021.json | ElliottWave-Forecast (Lewis Jones) | 2021-10-26 | WTI (USO 기준) | 0=2018-10 고점, A=2018-12 저점, B=2019-04 고점, C=2020-04 저점 | B |
| djia-elliott-1928.json | R.N. Elliott (Frost & Prechter 책 5.2절이 전함) | 책 | 다우 | 0=1928-11, A=1929-11, B=1930-04*, C=1932-07* | C |
| gold-frost-prechter.json | Frost & Prechter (책 6.3절) | 책 | 금 (월평균, datasets/gold-prices, ODC-PDDL) | 상승: 0=1970-01, 3=1973-07*, 5=1974-04 / 조정: A=1974-07*, B=1974-12, C=1976-08 | B |
| btc-ewf-2024.json | ElliottWave-Forecast (Daud Bhatti) | 2024-05-07 | 비트코인 | 0=2022-11, 1=2023-04, 2=2023-09 / 그 안: 3=2024-03, 4=2024-05 | B |
| btc-qcp-2023.json | QCP Capital (CoinDesk 기사, Omkar Godbole) | 2023-02-23 | 비트코인 | 하락 다섯 파: 0=2021-11, 1=2022-01, 2=2022-03, 3=2022-11 | C |

\* 표시는 본문이 달을 주지 않아 가격으로 정한 달. 금 3파는 1973년 125달러 고점 달, A파는 179.50 − 51 ≈ 128.5가 든 저점 달. 비트코인 EWF는 본문 가격 6개가 일봉 고저와 달러 단위까지 같다.

저자 4명(Frost & Prechter, R.N. Elliott, ElliottWave-Forecast, QCP Capital), 시장 5개(다우, S&P 500, WTI, 금, 비트코인) → 폭 계수 B = 1, 채점 상한 10점.

