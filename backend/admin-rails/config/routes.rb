Rails.application.routes.draw do
  # Liveness probe for the Go gateway / uptime monitors.
  get "up" => "rails/health#show", as: :rails_health_check

  namespace :admin do
    resources :disputes, only: [:index, :show] do
      member do
        post :resolve
      end
    end
    get "stats", to: "stats#index"
    get "audit", to: "audit#index"
  end
end
