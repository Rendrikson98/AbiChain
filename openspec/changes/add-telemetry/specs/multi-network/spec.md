# Spec Delta

## ADDED Requirements

### Requirement: Espera de confirmação por rede
O sistema SHALL aguardar a inclusão de uma transação em bloco consultando o recibo em intervalo fixo, configurável por rede (padrão 1 s), até o tempo máximo de confirmação da rede (padrão 120 s). Ao atingir o tempo máximo, o sistema MUST parar de consultar e lançar erro `timeout`.

#### Scenario: Intervalos distintos por rede
- **GIVEN** a rede `local` com intervalo de 50 ms e a rede `sepolia` com o padrão
- **WHEN** a aplicação executa uma transação em cada rede
- **THEN** a rede `local` consulta o recibo a cada 50 ms e a rede `sepolia` a cada 1 s

#### Scenario: Tempo máximo atingido
- **GIVEN** uma rede com tempo máximo de confirmação de 200 ms e uma transação que não é minerada
- **WHEN** a aplicação executa a transação
- **THEN** o sistema lança erro `timeout` e nenhuma consulta ao recibo é feita após o erro

#### Scenario: Configuração de espera inválida
- **WHEN** a aplicação configura uma rede com intervalo de consulta ou tempo máximo não positivo
- **THEN** o sistema lança um erro de configuração ao criar a instância
