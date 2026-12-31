@domain:chess
Feature: Chess960 in a game session
  When friends know the usual openings too well, they want to play Chess960, where the back row is shuffled, so both sides think for themselves from the first move.

  Rule: The host chooses Chess960 before the game, and a started game keeps its rules

    Scenario: Both people see Chess960 and the same shuffled back row
      Given Alice has a game session between Alice as White and Bob as Black
      When Alice chooses Chess960 for the game session
      And Alice and Bob start the game session
      Then Alice and Bob see the game session is Chess960
      And White and Black have the same back row, with each king between its rooks and a bishop on each square colour

    Scenario: A game nobody changed is standard chess
      Given Alice has a game session between Alice as White and Bob as Black
      When Alice and Bob start the game session
      Then Alice and Bob see the game session is not Chess960

    Scenario: The rules cannot change during the game
      Given Alice has an active Chess960 game session with Bob
      When Alice tries to change the game session to standard chess
      Then Alice is told the game session has already started
      And Alice and Bob see the game session is Chess960

  Rule: A king castles onto its own rook and both land on the squares they reach in standard chess

    Scenario: White castles by moving the king onto its own rook
      Given Alice has an active Chess960 game session with Bob where White can castle
      When Alice moves White's king onto its own rook
      Then White has castled to the usual squares
      And Black is to move in the game session

    Scenario: A king that has moved can no longer castle
      Given Alice has an active Chess960 game session with Bob where White's king has left its square and come back
      When Alice moves White's king onto its own rook
      Then Alice is told the move is illegal
      And White is to move in the game session

    Scenario: White checks a castle before sending it
      Given Alice opens chess settings
      And Alice chooses to confirm every chess move
      And Alice returns to the game's choices
      And Alice has an active Chess960 game session with Bob where White can castle
      When Alice picks White's king and then its own rook
      Then Alice can confirm the castle and it has not been sent

    Scenario: White sends a checked castle
      Given Alice opens chess settings
      And Alice chooses to confirm every chess move
      And Alice returns to the game's choices
      And Alice has an active Chess960 game session with Bob where White can castle
      And Alice picks White's king and then its own rook
      When Alice confirms the castle
      Then White has castled to the usual squares
      And Black is to move in the game session

  Rule: The computer plays Chess960 by the same rules
    No counter-example: the computer has no other rules to play by; every reply is checked like a person's move.

    Scenario: The computer answers from a shuffled back row
      Given Alice has an active Chess960 game session against a bot
      When Alice moves a pawn in the game session
      Then The bot answers with a legal Chess960 move
      And White is to move in the game session

  Rule: A clock in the game's choices starts standard chess, whatever was played last
    No counter-example: Chess960 is only started from the setup, where its name is shown.

    Scenario: A clock picked after a Chess960 game starts standard chess
      Given Alice has an active Chess960 game session against a bot
      And Alice leaves that practice board
      And Alice returns to the game's choices
      When Alice starts a bot game with the 5+3 preset
      Then Alice plays standard chess against the bot

  Rule: A finished Chess960 game stays in the history as Chess960

    Scenario: The review starts from the shuffled back row
      Given Alice has an active Chess960 game session with Bob where White can castle
      And Alice moves White's king onto its own rook
      And Bob resigns the game session
      When Alice reviews the finished game from the history
      Then Alice sees the review start from the shuffled back row
      And Alice's history calls the game Chess960

    Scenario: A standard game is not called Chess960
      Given Alice has an active game session between Alice as White and Bob as Black
      And Bob resigns the game session
      When Alice reviews the finished game from the history
      Then Alice's history does not call the game Chess960
