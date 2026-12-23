---------------------------- MODULE monetization ----------------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS
  BaseLimit, MaxAdRewards, MaxQuota, Currencies,
  AllowRepeatTrial, OverwriteContractedPrice, AllowAdsForPaid, InterruptActiveGame

ASSUME BaseLimit \in Nat \ {0}
ASSUME MaxAdRewards \in Nat
ASSUME MaxQuota = BaseLimit + MaxAdRewards
ASSUME Currencies \subseteq {"usd", "eur", "jpy"} /\ Currencies # {}
ASSUME AllowRepeatTrial \in BOOLEAN
ASSUME OverwriteContractedPrice \in BOOLEAN
ASSUME AllowAdsForPaid \in BOOLEAN
ASSUME InterruptActiveGame \in BOOLEAN

VARIABLES
  catalogVer, billingEnabled, online, providerUp, loading,
  deleted, everBilled, subStatus, liveCount,
  contractedVer, contractedCurrency,
  checkoutPending, checkoutVer, checkoutCurrency,
  disputed, inGrace, inActiveGame, modalInterrupt,
  used, adRewards, adShown, postDeleteChargePendingRefund,
  secondTrialGranted, priceCorrupted

vars == <<
  catalogVer, billingEnabled, online, providerUp, loading,
  deleted, everBilled, subStatus, liveCount,
  contractedVer, contractedCurrency,
  checkoutPending, checkoutVer, checkoutCurrency,
  disputed, inGrace, inActiveGame, modalInterrupt,
  used, adRewards, adShown, postDeleteChargePendingRefund,
  secondTrialGranted, priceCorrupted
>>

SubStatuses == {
  "none", "incomplete", "trialing", "active", "canceling", "delinquent", "ended"
}

LiveStatuses == {"trialing", "active", "canceling", "delinquent"}

AllCurrencies == {"none", "usd", "eur", "jpy"}

UiStates == {
  "hidden", "deleted", "loading", "offline", "provider_unavailable",
  "checkout_pending", "disputed", "trialing", "active", "canceling",
  "delinquent", "grace", "free"
}

PrimaryActions == {
  "none", "wait", "retry", "resolve_dispute",
  "manage", "reactivate", "fix_payment", "subscribe"
}

Entitled ==
  ~deleted /\ (subStatus \in {"trialing", "active", "canceling"} \/ inGrace)

UiVisible ==
  billingEnabled /\ ~deleted /\ ~loading /\ online /\ providerUp

UiState ==
  IF ~billingEnabled THEN "hidden"
  ELSE IF deleted THEN "deleted"
  ELSE IF loading THEN "loading"
  ELSE IF ~online THEN "offline"
  ELSE IF ~providerUp THEN "provider_unavailable"
  ELSE IF disputed THEN "disputed"
  ELSE IF checkoutPending \/ subStatus = "incomplete" THEN "checkout_pending"
  ELSE IF subStatus = "trialing" THEN "trialing"
  ELSE IF subStatus = "active" THEN "active"
  ELSE IF subStatus = "canceling" THEN "canceling"
  ELSE IF subStatus = "delinquent" THEN "delinquent"
  ELSE IF inGrace THEN "grace"
  ELSE "free"

PrimaryAction ==
  IF UiState \in {"hidden", "deleted", "loading"} THEN "none"
  ELSE IF UiState \in {"offline", "provider_unavailable"} THEN "retry"
  ELSE IF UiState = "checkout_pending" THEN "wait"
  ELSE IF UiState = "disputed" THEN "resolve_dispute"
  ELSE IF UiState \in {"trialing", "active"} THEN "manage"
  ELSE IF UiState = "canceling" THEN "reactivate"
  ELSE IF UiState = "delinquent" THEN "fix_payment"
  ELSE "subscribe"

DisputedAlertVisible == UiState = "disputed"

Init ==
  /\ catalogVer = 1
  /\ billingEnabled = TRUE
  /\ online = TRUE
  /\ providerUp = TRUE
  /\ loading = TRUE
  /\ deleted = FALSE
  /\ everBilled = FALSE
  /\ subStatus = "none"
  /\ liveCount = 0
  /\ contractedVer = 0
  /\ contractedCurrency = "none"
  /\ checkoutPending = FALSE
  /\ checkoutVer = 0
  /\ checkoutCurrency = "none"
  /\ disputed = FALSE
  /\ inGrace = FALSE
  /\ inActiveGame = FALSE
  /\ modalInterrupt = FALSE
  /\ used = 0
  /\ adRewards = 0
  /\ adShown = FALSE
  /\ postDeleteChargePendingRefund = FALSE
  /\ secondTrialGranted = FALSE
  /\ priceCorrupted = FALSE

FinishLoading ==
  /\ loading
  /\ loading' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

ToggleOnline ==
  /\ ~deleted
  /\ online' = ~online
  /\ UNCHANGED <<
       catalogVer, billingEnabled, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

ToggleProvider ==
  /\ ~deleted
  /\ providerUp' = ~providerUp
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

ToggleBillingEnabled ==
  /\ ~deleted
  /\ billingEnabled' = ~billingEnabled
  /\ UNCHANGED <<
       catalogVer, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

StartCheckout(cur) ==
  /\ cur \in Currencies
  /\ ~deleted /\ billingEnabled /\ online /\ providerUp /\ ~loading
  /\ ~checkoutPending /\ liveCount = 0 /\ subStatus \in {"none", "ended"}
  /\ checkoutPending' = TRUE
  /\ checkoutVer' = catalogVer
  /\ checkoutCurrency' = cur
  /\ subStatus' = "incomplete"
  /\ inGrace' = FALSE
  /\ adShown' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       disputed, inActiveGame, modalInterrupt,
       used, adRewards, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

CompleteCheckout ==
  /\ checkoutPending /\ ~deleted
  /\ checkoutPending' = FALSE
  /\ checkoutVer' = 0
  /\ checkoutCurrency' = "none"
  /\ everBilled' = TRUE
  /\ contractedVer' = checkoutVer
  /\ contractedCurrency' = checkoutCurrency
  /\ liveCount' = 1
  /\ inGrace' = FALSE
  /\ adShown' = FALSE
  /\ IF ~everBilled
       THEN /\ subStatus' = "trialing"
            /\ UNCHANGED secondTrialGranted
     ELSE IF AllowRepeatTrial
       THEN /\ subStatus' = "trialing"
            /\ secondTrialGranted' = TRUE
     ELSE /\ subStatus' = "active"
          /\ UNCHANGED secondTrialGranted
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, disputed, inActiveGame, modalInterrupt,
       used, adRewards, postDeleteChargePendingRefund,
       priceCorrupted
     >>

AbandonCheckout ==
  /\ checkoutPending
  /\ checkoutPending' = FALSE
  /\ checkoutVer' = 0
  /\ checkoutCurrency' = "none"
  /\ subStatus' = IF everBilled THEN "ended" ELSE "none"
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

TrialConverts ==
  /\ subStatus = "trialing" /\ ~deleted
  /\ subStatus' = "active"
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

Renew ==
  /\ subStatus = "active" /\ ~deleted /\ ~disputed
  /\ UNCHANGED vars

PaymentFails ==
  /\ subStatus = "active" /\ ~deleted
  /\ subStatus' = "delinquent"
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

PaymentRecovers ==
  /\ subStatus = "delinquent" /\ ~deleted /\ ~disputed
  /\ subStatus' = "active"
  /\ adShown' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

CancelAtPeriodEnd ==
  /\ subStatus \in {"trialing", "active"} /\ ~deleted
  /\ subStatus' = "canceling"
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

Reactivate ==
  /\ subStatus = "canceling" /\ ~deleted /\ ~disputed
  /\ subStatus' = "active"
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

Expire ==
  /\ subStatus \in {"canceling", "delinquent"} /\ ~deleted
  /\ subStatus' = "ended"
  /\ liveCount' = 0
  /\ disputed' = FALSE
  /\ inGrace' \in BOOLEAN
  /\ adShown' = IF inGrace' THEN FALSE ELSE adShown
  /\ modalInterrupt' = IF inActiveGame THEN FALSE ELSE modalInterrupt
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       inActiveGame, used, adRewards,
       postDeleteChargePendingRefund, secondTrialGranted, priceCorrupted
     >>

EndGrace ==
  /\ inGrace /\ ~deleted
  /\ inGrace' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

DisputeOpened ==
  /\ subStatus \in {"active", "canceling", "delinquent"} /\ ~disputed /\ ~deleted
  /\ disputed' = TRUE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

DisputeWon ==
  /\ disputed /\ ~deleted
  /\ disputed' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

DisputeLost ==
  /\ disputed /\ ~deleted
  /\ disputed' = FALSE
  /\ subStatus' = "ended"
  /\ liveCount' = 0
  /\ inGrace' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

BumpCatalogPrice ==
  /\ catalogVer = 1
  /\ catalogVer' = 2
  /\ IF OverwriteContractedPrice /\ subStatus \in LiveStatuses /\ contractedVer = 1
       THEN /\ contractedVer' = 2
            /\ priceCorrupted' = TRUE
       ELSE UNCHANGED <<contractedVer, priceCorrupted>>
  /\ UNCHANGED <<
       billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted
     >>

EnterGame ==
  /\ ~inActiveGame /\ ~deleted /\ ~loading
  /\ inActiveGame' = TRUE
  /\ modalInterrupt' = FALSE
  /\ adShown' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, used, adRewards,
       postDeleteChargePendingRefund, secondTrialGranted, priceCorrupted
     >>

LeaveGame ==
  /\ inActiveGame
  /\ inActiveGame' = FALSE
  /\ modalInterrupt' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, used, adRewards, adShown,
       postDeleteChargePendingRefund, secondTrialGranted, priceCorrupted
     >>

ConsumeQuota ==
  /\ ~deleted /\ ~loading
  /\ (Entitled \/ used < BaseLimit + adRewards)
  /\ used' = IF Entitled THEN used ELSE used + 1
  /\ modalInterrupt' = IF inActiveGame THEN FALSE ELSE modalInterrupt
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, adRewards, adShown,
       postDeleteChargePendingRefund, secondTrialGranted, priceCorrupted
     >>

WatchRewardedAd ==
  /\ ~deleted /\ ~loading /\ ~inActiveGame /\ adRewards < MaxAdRewards
  /\ (~Entitled \/ AllowAdsForPaid)
  /\ adShown' = TRUE
  /\ adRewards' = IF ~Entitled THEN adRewards + 1 ELSE adRewards
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

ResetQuotaWindow ==
  /\ ~deleted /\ (used > 0 \/ adRewards > 0 \/ adShown)
  /\ used' = 0
  /\ adRewards' = 0
  /\ adShown' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       postDeleteChargePendingRefund, secondTrialGranted, priceCorrupted
     >>

DeleteAccount ==
  /\ ~deleted
  /\ deleted' = TRUE
  /\ checkoutPending' = FALSE
  /\ checkoutVer' = 0
  /\ checkoutCurrency' = "none"
  /\ subStatus' =
       IF subStatus \in LiveStatuses \/ subStatus = "incomplete"
         THEN "ended"
         ELSE subStatus
  /\ liveCount' = 0
  /\ disputed' = FALSE
  /\ inGrace' = FALSE
  /\ inActiveGame' = FALSE
  /\ modalInterrupt' = FALSE
  /\ used' = 0
  /\ adRewards' = 0
  /\ adShown' = FALSE
  /\ postDeleteChargePendingRefund' \in
       IF subStatus \in LiveStatuses \/ checkoutPending THEN BOOLEAN ELSE {FALSE}
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       everBilled, contractedVer, contractedCurrency,
       secondTrialGranted, priceCorrupted
     >>

RefundPostDeleteCharge ==
  /\ deleted /\ postDeleteChargePendingRefund
  /\ postDeleteChargePendingRefund' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame, modalInterrupt,
       used, adRewards, adShown,
       secondTrialGranted, priceCorrupted
     >>

TriggerExpiryOrCollapse ==
  /\ ~deleted /\ ~loading /\ (subStatus \in {"delinquent", "ended"} \/ inGrace)
  /\ modalInterrupt' = IF inActiveGame THEN InterruptActiveGame ELSE TRUE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

DismissModal ==
  /\ modalInterrupt
  /\ modalInterrupt' = FALSE
  /\ UNCHANGED <<
       catalogVer, billingEnabled, online, providerUp, loading,
       deleted, everBilled, subStatus, liveCount,
       contractedVer, contractedCurrency,
       checkoutPending, checkoutVer, checkoutCurrency,
       disputed, inGrace, inActiveGame,
       used, adRewards, adShown, postDeleteChargePendingRefund,
       secondTrialGranted, priceCorrupted
     >>

Next ==
  \/ FinishLoading
  \/ ToggleOnline
  \/ ToggleProvider
  \/ ToggleBillingEnabled
  \/ \E cur \in Currencies : StartCheckout(cur)
  \/ CompleteCheckout
  \/ AbandonCheckout
  \/ TrialConverts
  \/ Renew
  \/ PaymentFails
  \/ PaymentRecovers
  \/ CancelAtPeriodEnd
  \/ Reactivate
  \/ Expire
  \/ EndGrace
  \/ DisputeOpened
  \/ DisputeWon
  \/ DisputeLost
  \/ BumpCatalogPrice
  \/ EnterGame
  \/ LeaveGame
  \/ ConsumeQuota
  \/ WatchRewardedAd
  \/ ResetQuotaWindow
  \/ DeleteAccount
  \/ RefundPostDeleteCharge
  \/ TriggerExpiryOrCollapse
  \/ DismissModal

Spec == Init /\ [][Next]_vars

FairSpec ==
  /\ Spec
  /\ WF_vars(CompleteCheckout \/ AbandonCheckout)
  /\ WF_vars(RefundPostDeleteCharge)

TypeOK ==
  /\ catalogVer \in {1, 2}
  /\ billingEnabled \in BOOLEAN
  /\ online \in BOOLEAN
  /\ providerUp \in BOOLEAN
  /\ loading \in BOOLEAN
  /\ deleted \in BOOLEAN
  /\ everBilled \in BOOLEAN
  /\ subStatus \in SubStatuses
  /\ liveCount \in 0..2
  /\ contractedVer \in {0, 1, 2}
  /\ contractedCurrency \in AllCurrencies
  /\ checkoutPending \in BOOLEAN
  /\ checkoutVer \in {0, 1, 2}
  /\ checkoutCurrency \in AllCurrencies
  /\ disputed \in BOOLEAN
  /\ inGrace \in BOOLEAN
  /\ inActiveGame \in BOOLEAN
  /\ modalInterrupt \in BOOLEAN
  /\ used \in 0..MaxQuota
  /\ adRewards \in 0..MaxAdRewards
  /\ adShown \in BOOLEAN
  /\ postDeleteChargePendingRefund \in BOOLEAN
  /\ secondTrialGranted \in BOOLEAN
  /\ priceCorrupted \in BOOLEAN

NoDuplicateLiveSubscriptions == liveCount <= 1

NoSecondFreeTrial == ~secondTrialGranted

PriceVersionImmutability ==
  /\ ~priceCorrupted
  /\ (subStatus \in LiveStatuses =>
        contractedVer \in {1, 2} /\ contractedCurrency # "none")

AdFreeGuarantee == Entitled => ~adShown

ActiveGameNonInterruption == inActiveGame => ~modalInterrupt

QuotaBoundInvariant == ~Entitled => used <= BaseLimit + adRewards

DeletedAccountCannotRenew ==
  deleted => ~checkoutPending /\ subStatus \notin {"trialing", "active"}

TotalDefinedUiState ==
  /\ UiState \in UiStates
  /\ PrimaryAction \in PrimaryActions
  /\ (~billingEnabled => UiState # "loading")
  /\ ~(Entitled /\ subStatus # "ended" /\ PrimaryAction = "subscribe")
  /\ (UiVisible /\ disputed => DisputedAlertVisible)

EventualSettlement ==
  /\ []<>(~checkoutPending)
  /\ [](postDeleteChargePendingRefund => <>~postDeleteChargePendingRefund)

=============================================================================
